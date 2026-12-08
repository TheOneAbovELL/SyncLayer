import Image from '@tiptap/extension-image';
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { ImageOff } from 'lucide-react';
import { useBlobUrl } from '../lib/media';

/**
 * Document image: stores only the server file id (never a URL, never base64), so images stay inside the document's tenant,
 * are fetched with the viewer's own credentials, and syncs through Yjs as a few bytes.
 */
function View({ node, extension, selected }: NodeViewProps) {
  const fileId = node.attrs.fileId as string | null;
  const img = useBlobUrl(fileId ? `/workspaces/${extension.options.wid}/files/${fileId}` : null);
  return (
    <NodeViewWrapper className="my-2" data-drag-handle>
      {img.url ? (
        <img src={img.url} alt={node.attrs.alt ?? ''} className={`max-w-full rounded-md ${selected ? 'ring-2 ring-accent' : ''}`} />
      ) : img.error ? (
        <div role="img" aria-label="Image unavailable" className="flex items-center gap-2 rounded-md border border-dashed border-border p-4 text-sm text-muted">
          <ImageOff className="h-4 w-4" />
          Image unavailable (offline or no access)
        </div>
      ) : (
        <div className="skeleton h-32 w-full rounded-md" aria-hidden />
      )}
    </NodeViewWrapper>
  );
}
export const DocImage = Image.extend<{ wid: string }>({
  addOptions() {
    return { ...this.parent?.(), wid: '' };
  },
  addAttributes() {
    return {
      fileId: { default: null, parseHTML: (el) => el.getAttribute('data-file-id'), renderHTML: (a) => (a.fileId ? { 'data-file-id': a.fileId } : {}) },
      alt: { default: '' },
    };
  },
  parseHTML() {
    return [{ tag: 'img[data-file-id]' }];
  }, // pasted external <img> tags are NOT converted (no remote image loading)
  addNodeView() {
    return ReactNodeViewRenderer(View);
  },
});
