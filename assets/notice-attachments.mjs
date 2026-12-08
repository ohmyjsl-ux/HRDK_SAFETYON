import {NOTICE_PATH, readNoticeFile} from './safetyon-files.mjs?v=20261208-1';

const PDF_ROOT = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
const PDF_SOURCE = `${PDF_ROOT}legacy/build/`;
let pdfLibrary;
let teardown;
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export function clearNoticeAttachments() { teardown?.(); teardown = null; }

export function renderNoticeAttachments(root, notices) {
  clearNoticeAttachments();
  const cfg = window.SAFETY_ON_SUPABASE;
  const client = window.__safetyNoticePublicClient?.();
  if (!cfg?.url || !client) return;
  const abort = new AbortController(), cleanups = [];
  const started = new WeakSet();
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      observer.unobserve(entry.target);
      void load(entry.target);
    }
  }, { root, rootMargin: '150px 0px' }) : null;
  teardown = () => { abort.abort(); observer?.disconnect(); cleanups.forEach(fn => fn()); };

  async function load(slot) {
    if (started.has(slot) || abort.signal.aborted) return;
    started.add(slot);
    const notice = notices[Number(slot.dataset.noticeAttachment)];
    const path = notice?.attachmentPath;
    const name = notice.attachmentName || '첨부파일';
    const status = el('p', 'notice-file-status', '첨부파일을 불러오는 중…');
    status.setAttribute('role','status');
    slot.replaceChildren(status);
    let link;
    try {
      const blob = await readNoticeFile(client, path);
      if (abort.signal.aborted) return;
      const source = URL.createObjectURL(blob);
      cleanups.push(() => URL.revokeObjectURL(source));
      link = el('a', 'notice-file-link', `${path.endsWith('.pdf') ? 'PDF' : '이미지'} 원본 열기 ↗`);
      link.href = source; link.target = '_blank'; link.rel = 'noopener noreferrer';
      slot.append(el('div','notice-file-name',name),link);
      if (!path.endsWith('.pdf')) {
        const img = el('img','notice-file-image'); img.src = source; img.alt = name; img.decoding = 'async';
        img.onerror = () => { status.hidden = false; status.textContent = '이미지를 표시할 수 없습니다.'; };
        slot.insertBefore(img,link); status.hidden = true;
        return;
      }
      pdfLibrary ??= import(`${PDF_SOURCE}pdf.min.mjs`).catch(error => { pdfLibrary = null; throw error; });
      const pdfjs = await pdfLibrary;
      if (abort.signal.aborted) return;
      pdfjs.GlobalWorkerOptions.workerSrc = `${PDF_SOURCE}pdf.worker.min.mjs`;
      const task = pdfjs.getDocument({data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, enableXfa: false,
        cMapUrl: `${PDF_ROOT}cmaps/`, cMapPacked: true, standardFontDataUrl: `${PDF_ROOT}standard_fonts/`});
      if (abort.signal.aborted) { void task.destroy().catch(()=>{}); return; }
      cleanups.push(() => { void task.destroy().catch(()=>{}); });
      const pdf = await task.promise;
      if (abort.signal.aborted) return;
      const viewer = el('div','notice-file-pdf');
      const canvas = el('canvas'); canvas.setAttribute('role','img');
      const controls = el('div','notice-file-controls');
      const prev = el('button','','이전'), next = el('button','','다음'), counter = el('span');
      prev.type = next.type = 'button'; counter.setAttribute('aria-live','polite');
      controls.append(prev,counter,next); viewer.append(controls,canvas); slot.insertBefore(viewer,link);
      let pageNumber = 1, busy = false;
      async function draw(number) {
        if (busy || abort.signal.aborted) return;
        busy = true; prev.disabled = next.disabled = true;
        try {
          const page = await pdf.getPage(number);
          if (abort.signal.aborted) return;
          const unit = page.getViewport({scale:1});
          const width = Math.max(240,viewer.clientWidth);
          const scale = Math.min(width * Math.min(devicePixelRatio || 1, 2) / unit.width, Math.sqrt(2400000/(unit.width*unit.height)), 2.8);
          const viewport = page.getViewport({scale});
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
          page.cleanup(); pageNumber = number;
          canvas.setAttribute('aria-label',`${name} ${pageNumber}쪽`);
          counter.textContent = `${pageNumber} / ${pdf.numPages}쪽`;
          status.hidden = true;
        } catch {
          if (!abort.signal.aborted) { status.hidden = false; status.textContent = '페이지를 표시하지 못했습니다. 원본을 열어 주세요.'; }
        } finally { busy = false; prev.disabled = pageNumber <= 1; next.disabled = pageNumber >= pdf.numPages; }
      }
      prev.onclick = () => void draw(pageNumber-1);
      next.onclick = () => void draw(pageNumber+1);
      await draw(1);
    } catch {
      if (abort.signal.aborted) return;
      status.hidden = false;
      status.textContent = link ? '미리보기를 표시하지 못했습니다. 아래에서 원본을 열어 주세요.' : '첨부파일을 불러오지 못했습니다.';
      if (!link) {
        const retry = el('button','notice-file-retry','다시 시도'); retry.type = 'button';
        retry.onclick = () => { started.delete(slot); void load(slot); }; slot.append(retry);
      }
    }
  }
  for (const slot of root.querySelectorAll('[data-notice-attachment]')) {
    const notice = notices[Number(slot.dataset.noticeAttachment)];
    if (!NOTICE_PATH.test(notice?.attachmentPath || '')) { slot.remove(); continue; }
    if (observer) observer.observe(slot); else void load(slot);
  }
}
window.SafetyNoticePreview = {render: renderNoticeAttachments, clear: clearNoticeAttachments};
