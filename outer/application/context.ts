export interface Context {
    role: 'pet' | 'chat' | 'control' | 'service';
    revision: string;
    signal: AbortSignal;
    state: Record<string, unknown>;
    onActivate(start: () => void | (() => void)): void;
    onDispose(cleanup: () => void): void;
    onPublish(callback: () => void): void;
}
