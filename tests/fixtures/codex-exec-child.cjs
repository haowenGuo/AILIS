const mode = process.argv[2];
if (mode === 'order') {
    process.stdout.write('A_STDOUT\n');
    setTimeout(() => process.stderr.write('B_STDERR\n'), 80);
    setTimeout(() => process.stdout.write('C_STDOUT\n'), 160);
} else if (mode === 'utf8') {
    const bytes = Buffer.from('\u4e2d');
    process.stdout.write(bytes.subarray(0, 1));
    setTimeout(() => process.stdout.write(bytes.subarray(1)), 80);
} else if (mode === 'large') {
    process.stdout.write('HEAD\n' + 'x'.repeat(6000) + '\nFINAL_DIAGNOSTIC\n');
    process.exitCode = 42;
} else if (mode === 'buffer-cap') {
    process.stdout.write('HEAD\n' + 'x'.repeat(2 * 1024 * 1024) + '\nFINAL_DIAGNOSTIC\n');
} else if (mode === 'long') {
    process.stdout.write('FIRST\n');
    setTimeout(() => process.stdout.write('LAST\n'), Number(process.argv[3]));
} else if (mode === 'echo') {
    process.stdout.write('READY\n');
    process.stdin.once('data', bytes => {
        process.stdout.write('REPLY:' + bytes.toString());
        process.exitCode = 0;
        process.stdin.destroy();
    });
} else if (mode === 'signal') {
    process.kill(process.pid, 'SIGTERM');
} else if (mode === 'hold') {
    process.stdout.write(`PID:${process.pid}\n`);
    setInterval(() => {}, 1000);
} else if (mode === 'cwd') {
    process.stdout.write(process.cwd());
} else {
    throw new Error('Unknown fixture mode: ' + mode);
}
