const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { createHash } = require('node:crypto');
const release = require('./codex-exec-release.json');

const CODEX_VERSION = release.version;

function defaultBinary() {
    if (process.env.AILIS_CODEX_EXEC_BINARY) return process.env.AILIS_CODEX_EXEC_BINARY;
    const platform = release.platforms[`${process.platform}-${process.arch}`];
    if (!platform) throw new Error(`Codex exec candidate is not validated for ${process.platform}-${process.arch}`);
    const suffix = [CODEX_VERSION, platform.directory, 'package', 'vendor', platform.target, 'bin', platform.executable];
    const packaged = process.resourcesPath && path.join(process.resourcesPath, 'codex-exec', ...suffix);
    if (packaged && fs.existsSync(packaged)) return packaged;
    // ELECTRON_RUN_AS_NODE can lack resourcesPath during archive verification.
    if (path.basename(path.dirname(__dirname)) === 'app.asar') {
        return path.join(__dirname, '..', '..', 'codex-exec', ...suffix);
    }
    return path.join(__dirname, '..', '.local', 'codex-exec', ...suffix);
}

class CodexExecClient extends EventEmitter {
    constructor({ binary = defaultBinary(), env = process.env } = {}) {
        super();
        this.binary = binary;
        this.env = env;
        this.nextId = 1;
        this.pending = new Map();
        this.failure = null;
        this.closing = false;
        this.stderr = '';
    }

    async start() {
        if (this.failure) throw this.failure;
        if (this.closing) throw new Error('Codex exec-server is closed');
        if (!this.startPromise) this.startPromise = this.startInner();
        return this.startPromise;
    }

    async startInner() {
        if (!fs.existsSync(this.binary)) throw new Error(`Pinned Codex exec-server not installed: ${this.binary}`);
        const platform = release.platforms[`${process.platform}-${process.arch}`];
        if (!platform) throw new Error('No verified Codex exec binary for this host');
        const hash = createHash('sha256');
        for await (const chunk of fs.createReadStream(this.binary)) hash.update(chunk);
        if (hash.digest('hex') !== platform.sha256) throw new Error('Codex exec-server binary SHA256 mismatch');
        if (this.closing) throw new Error('Codex exec-server was closed during startup');
        // Never borrow the user's logged-in Codex home/config. This local server
        // does not use a model, authentication, an Agent thread or a network port.
        this.home = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-codex-exec-'));
        this.child = spawn(this.binary, ['exec-server', '--listen', 'stdio', '--concurrent-requests', '64'], {
            env: { ...this.env, CODEX_HOME: this.home },
            stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true
        });
        this.closed = new Promise(resolve => this.child.once('close', resolve));
        this.child.on('error', error => this.fail(error));
        this.child.once('close', (code, signal) => {
            this.fail(new Error(`Codex exec-server ${this.closing ? 'closed' : 'exited'}: code=${code}, signal=${signal}`));
        });
        this.child.stdin.on('error', error => this.fail(error));
        this.child.stderr.on('data', chunk => { this.stderr = (this.stderr + chunk.toString()).slice(-8192); });
        this.lines = readline.createInterface({ input: this.child.stdout });
        this.lines.on('line', line => {
            try { this.receive(JSON.parse(line)); }
            catch (error) { this.fail(new Error(`Invalid exec-server frame: ${error.message}`)); }
        });
        const timer = setTimeout(() => this.fail(new Error('Codex exec-server initialize timed out')), 30000);
        try {
            const initialized = await this.request('initialize', { clientName: 'ailis-exec-tools' });
            if (initialized.environmentInfo?.executorVersion !== CODEX_VERSION) {
                throw new Error(`Expected Codex ${CODEX_VERSION}, got ${initialized.environmentInfo?.executorVersion}`);
            }
            this.info = initialized.environmentInfo;
            await this.send({ method: 'initialized', params: {} });
            return this.info;
        } catch (error) {
            this.fail(error);
            throw error;
        } finally { clearTimeout(timer); }
    }

    receive(message) {
        if (message.id !== undefined) {
            const pending = this.pending.get(message.id);
            if (!pending) return;
            this.pending.delete(message.id);
            if (message.error) pending.reject(new Error(`${message.error.code}: ${message.error.message}`));
            else pending.resolve(message.result);
        } else if (message.method) this.emit('notification', message.method, message.params);
    }

    async send(message) {
        if (this.failure) throw this.failure;
        if (this.closing || !this.child) throw new Error('Codex exec-server is not open');
        await new Promise((resolve, reject) => {
            this.child.stdin.write(JSON.stringify(message) + '\n', error => error ? reject(error) : resolve());
        });
    }

    request(method, params) {
        if (this.failure) return Promise.reject(this.failure);
        if (this.closing) return Promise.reject(new Error('Codex exec-server is closed'));
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.send({ id, method, params }).catch(error => {
                this.pending.delete(id);
                reject(error);
            });
        });
    }

    fail(error) {
        if (this.failure) return;
        this.failure = error;
        for (const pending of this.pending.values()) pending.reject(error);
        this.pending.clear();
        this.emit('failure', error);
        // Losing IPC must not silently rerun a command on a new server.
        this.child?.stdin.destroy();
        this.child?.kill('SIGKILL');
    }

    async close() {
        this.closing = true;
        if (!this.child) return;
        this.child.stdin.end();
        const timer = setTimeout(() => this.child.kill('SIGKILL'), 3000);
        try { await this.closed; }
        finally {
            clearTimeout(timer);
            this.lines?.close();
            if (this.home) fs.rmSync(this.home, { recursive: true, force: true });
        }
    }
}

module.exports = { CodexExecClient, CODEX_VERSION, defaultBinary };
