import {checkFile, uploadFile, NOTICE_BUCKET, NOTICE_PATH} from './safetyon-files.mjs?v=20261208-1';

const $ = id => document.getElementById(id);
const field = $('nAttachment'), state = $('nAttachmentState'), remove = $('nAttachmentRemove');
const removeLabel = $('nAttachmentRemoveLabel');
let existing = null;

function showState() {
  const selected = field.files[0];
  removeLabel.hidden = !existing || !!selected;
  state.textContent = selected ? `선택한 파일: ${selected.name}`
    : existing ? `현재 첨부: ${existing.attachment_name || '첨부파일'}` : '';
}
field.addEventListener('change', () => { remove.checked = false; showState(); });

window.SafetyNoticeAttachments = {
  reset(row = null) {
    existing = row?.attachment_path ? row : null;
    field.value = '';
    remove.checked = false;
    showState();
  },
  async prepare(client) {
    const file = field.files[0];
    if (!file) return { changes: remove.checked ? {attachment_path: null, attachment_name: null} : {} };
    const { ext, mime } = await checkFile(file);
    const path = `${crypto.randomUUID()}.${ext}`;
    state.textContent = '첨부파일을 올리는 중…';
    try { await uploadFile(client, NOTICE_BUCKET, path, file, mime); }
    finally { showState(); }
    const name = file.name.replace(/[\x00-\x1f\x7f]/g, '').trim();
    return { changes: { attachment_path: path, attachment_name: [...name].slice(0,180).join('') || `첨부파일.${ext}` } };
  },
  async discard(client, path) {
    if (!NOTICE_PATH.test(path || '')) return;
    // Storage policy only permits deleting objects with no remaining references.
    try { await client.storage.from(NOTICE_BUCKET).remove([path]); } catch {}
  }
};
