import { api } from './api';
import { useStore } from '../store';
import type { MediaItem } from '../types';
import { uid } from './time';

export async function importFiles(files: File[] | FileList): Promise<MediaItem[]> {
  const list = Array.from(files).filter(f => f.size > 0);
  if (!list.length) return [];
  const store = useStore.getState(); const project = store.project; if (!project) { store.toast('Open or create a project before importing media.', 'warning'); return []; }
  store.toast(`Importing ${list.length} file${list.length > 1 ? 's' : ''}…`, 'info');
  try {
    const res = await api.uploadFiles(list);
    const good = res.items.filter((x): x is MediaItem => !x.error && !!x.id) as MediaItem[];
    const errors = res.items.filter(x => x.error);
    if (!good.length) {
      errors.forEach(e => store.toast(`${e.originalName || 'File'}: ${e.error}`, 'error'));
      return [];
    }
    let activeFolder = store.activeBin !== 'all' && store.activeBin !== 'unused' && project.bins.some(b => b.id === store.activeBin) ? store.activeBin : (project.bins[0]?.id || null);
    const newBinId = activeFolder ? null : uid('bin');
    const withFolders = good.map(m => ({ ...m, folderId: activeFolder || newBinId, tags: m.tags || [] }));
    store.mutate('Import Media', p => ({
      ...p,
      bins: newBinId ? [...p.bins, { id: newBinId, name: '01 · Footage', color: '#3b82b8', parentId: null }] : p.bins,
      media: [...p.media, ...withFolders],
    }));
    const first = withFolders[0];
    store.selectMedia(first.id);
    if (errors.length) errors.forEach(e => store.toast(`${e.originalName || 'File'}: ${e.error}`, 'error'));
    store.toast(`Imported ${withFolders.length} item${withFolders.length > 1 ? 's' : ''}.${withFolders.some(m => m.proxyUrl) ? ' Browser proxies are ready.' : ''}`, 'success');
    return withFolders;
  } catch (err) {
    store.toast((err as Error).message || 'Import failed.', 'error');
    return [];
  }
}

export function openFilePicker(opts: { multiple?: boolean; accept?: string; onFiles: (files: File[]) => void }) {
  const input = document.createElement('input'); input.type = 'file'; input.multiple = opts.multiple !== false; input.accept = opts.accept || 'video/*,audio/*,image/*,.mov,.mp4,.mkv,.mxf,.m4a,.wav,.mp3,.aiff,.flac,.png,.jpg,.jpeg,.webp,.tif,.tiff';
  input.style.display = 'none'; document.body.appendChild(input);
  input.onchange = () => { const files = Array.from(input.files || []); document.body.removeChild(input); if (files.length) opts.onFiles(files); };
  input.click();
}
