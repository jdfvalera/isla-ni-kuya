import { useEffect, useState } from 'react';
/** True once a newer version of the app has been deployed than the one running. */
export function useUpdateAvailable() {
    const [available, setAvailable] = useState(false);
    useEffect(() => {
        if (!import.meta.env.PROD)
            return;
        let stopped = false;
        const check = async () => {
            if (document.visibilityState !== 'visible')
                return;
            try {
                const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
                const { build } = (await res.json());
                if (!stopped && build && build !== __BUILD_ID__)
                    setAvailable(true);
            }
            catch {
                /* offline: check again later */
            }
        };
        void check();
        document.addEventListener('visibilitychange', check);
        const timer = setInterval(check, 5 * 60 * 1000);
        return () => {
            stopped = true;
            document.removeEventListener('visibilitychange', check);
            clearInterval(timer);
        };
    }, []);
    return available;
}
