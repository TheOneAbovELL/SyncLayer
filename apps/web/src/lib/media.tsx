import { useEffect, useState } from 'react';
import { apiBlob } from './api';

const cache = new Map<string, Promise<string>>();
/** Object URL for an authenticated resource, cached per path for the session. `bust` forces a refetch (e.g. after a new avatar). */
export function blobUrl(path: string, bust = 0): Promise<string> {
  const key = `${path}#${bust}`;
  let p = cache.get(key);
  if (!p) {
    p = apiBlob(path).then((b) => URL.createObjectURL(b));
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}
export function useBlobUrl(path: string | null, bust = 0) {
  const [state, setState] = useState<{ url?: string; error?: boolean }>({});
  useEffect(() => {
    let live = true;
    setState({});
    if (path)
      blobUrl(path, bust).then(
        (url) => live && setState({ url }),
        () => live && setState({ error: true }),
      );
    return () => {
      live = false;
    };
  }, [path, bust]);
  return state;
}
export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Downloads an authenticated file through the browser (Content-Disposition is not available for blob URLs, so name it ourselves). */
export async function downloadFile(path: string, name: string) {
  const url = URL.createObjectURL(await apiBlob(path));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
