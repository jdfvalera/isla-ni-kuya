// The name last used on this device, to prefill the sign-up and log-in forms.
export function lastName() {
    try {
        return localStorage.getItem('sq:name') ?? '';
    }
    catch {
        return '';
    }
}
export function rememberName(name) {
    try {
        localStorage.setItem('sq:name', name);
    }
    catch {
        /* ignore */
    }
}
