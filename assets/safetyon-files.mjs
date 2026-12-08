export const RESULT_MAX_BYTES = 25 * 1024 * 1024;
export const NOTICE_MAX_BYTES = 10 * 1024 * 1024;
export const NOTICE_BUCKET = 'safety-notice-files';
export const RESULT_BUCKET = 'safety-report-results';
export const NOTICE_PATH = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/;

export async function checkFile(file, { pdfOnly = false, limit = NOTICE_MAX_BYTES } = {}) {
  if (!file?.size || file.size > limit) throw Error(`${limit / 1048576}MB 이하의 파일을 선택해 주세요.`);
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const begins = (signature, offset = 0) => signature.every((b, i) => bytes[i + offset] === b);
  const ascii = (s, offset) => begins([...s].map(c => c.charCodeAt(0)), offset);
  if (ascii('%PDF-')) {
    const tail = await file.slice(-2048).text();
    if (tail.includes('%%EOF')) return { ext: 'pdf', mime: 'application/pdf' };
  } else if (!pdfOnly) {
    if (begins([255, 216, 255])) return { ext: 'jpg', mime: 'image/jpeg' };
    if (begins([137, 80, 78, 71, 13, 10, 26, 10])) return { ext: 'png', mime: 'image/png' };
    if (ascii('RIFF') && ascii('WEBP', 8)) return { ext: 'webp', mime: 'image/webp' };
  }
  throw Error(pdfOnly ? '올바른 PDF 파일을 선택해 주세요.' : 'JPG, PNG, WebP 이미지 또는 PDF 파일을 선택해 주세요.');
}

export async function uploadFile(client, bucket, path, file, mime) {
  const { error } = await client.storage.from(bucket).upload(path, file, {
    contentType: mime, cacheControl: '0', upsert: false
  });
  if (error) throw Error(`파일을 올리지 못했습니다. 저장소 설정과 업로드 한도를 확인해 주세요. (${error.message})`);
}

export async function readNoticeFile(client, path) {
  if (!NOTICE_PATH.test(path || '')) throw Error('첨부파일 주소를 확인할 수 없습니다.');
  const { data, error } = await client.storage.from(NOTICE_BUCKET).download(path);
  if (error || !data?.size || data.size > NOTICE_MAX_BYTES) throw Error('첨부파일을 불러오지 못했습니다.');
  const {ext, mime} = await checkFile(data);
  if (!path.endsWith(`.${ext}`)) throw Error('첨부파일 형식이 일치하지 않습니다.');
  return data.slice(0,data.size,mime);
}
