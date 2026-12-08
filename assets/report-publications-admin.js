import {checkFile, uploadFile, RESULT_BUCKET, RESULT_MAX_BYTES} from './safetyon-files.mjs?v=20261208-1';
import {escapeHtml as esc,koreanDate} from './report-core.mjs';
const $=id=>document.getElementById(id);
const sizeText=n=>Number(n)<1024*1024?`${Math.max(1,Math.round(Number(n)/1024))}KB`:`${(Number(n)/1024/1024).toFixed(1)}MB`;
let rows=[],offset=0,loadRequest=null,uploading=false,authVersion=0;
const month=$('publicationMonth'),title=$('publicationTitle'),file=$('publicationFile'),message=$('publicationAdminMessage');
month.value=koreanDate().slice(0,7);
function note(text,bad=false){message.textContent=text;message.style.color=bad?'#b42318':'#526a86';message.hidden=false;}
function getClient(){
  const client=window.__safetyAdminBridge?.getClient();
  if(!client)throw Error('관리자 로그인이 필요합니다.');
  return client;
}
async function rpc(name,params){
  const {data,error}=await getClient().rpc(name,params);
  if(error)throw Error(error.message);
  return data;
}
async function openDocument(path){
  if(!/^[a-f0-9-]{36}\.pdf$/i.test(path||''))throw Error('PDF 파일 경로를 확인할 수 없습니다.');
  const {data,error}=await getClient().storage.from(RESULT_BUCKET).createSignedUrl(path,300);
  if(error||!data?.signedUrl)throw Error('PDF를 열지 못했습니다. 관리자 로그인과 파일을 확인해 주세요.');
  const url=new URL(data.signedUrl);
  if(url.protocol!=='https:'||url.origin!==new URL(window.SAFETY_ON_SUPABASE.url).origin||!url.pathname.startsWith(`/storage/v1/object/sign/${RESULT_BUCKET}/`))throw Error('PDF 주소를 확인할 수 없습니다.');
  return url.href;
}
function render(){
  $('publicationLoadedCount').textContent=`${rows.length}건 불러옴`;
  $('publicationAdminList').innerHTML=rows.length?rows.map(p=>`<article class="notice publication-document" data-publication="${esc(p.id)}"><div class="notice-head"><strong>${esc(p.report_month.slice(0,7))}</strong><span class="state">${p.published?'게시중':'비공개'}</span><span class="order-chip">PDF · ${sizeText(p.file_size)}</span></div><h3>${esc(p.title)}</h3><p class="meta summary">${esc(p.summary)}</p><div class="publication-actions"><button class="btn light publication-preview" type="button">PDF 확인 ↗</button><button class="btn publication-toggle" type="button">${p.published?'비공개로 전환':'공유용 PDF 게시'}</button></div><p class="publication-preview-message meta" role="status"></p><details><summary>제목·설명 수정</summary><div class="publication-edit"><label>대상 월<input class="pub-month" type="month" value="${esc(p.report_month.slice(0,7))}"></label><label>제목<input class="pub-title" maxlength="120" value="${esc(p.title)}"></label><label>설명<textarea class="pub-summary" maxlength="800" rows="3">${esc(p.summary)}</textarea></label><button type="button" class="btn light publication-save">수정 저장</button></div></details><p class="publication-save-message meta" role="status"></p></article>`).join(''):'<p class="empty">등록된 월별 결과 자료가 없습니다.</p>';
  $('publicationAdminList').querySelectorAll('[data-publication]').forEach(article=>{
    const p=rows.find(r=>r.id===article.dataset.publication);
    article.querySelector('.publication-preview').onclick=async e=>{
      const version=authVersion,b=e.currentTarget,slot=article.querySelector('.publication-preview-message'),popup=window.open('about:blank','_blank');if(popup)popup.opener=null;b.disabled=true;
      try{const href=await openDocument(p.storage_path);if(version!==authVersion)throw Error('로그인이 변경되었습니다.');const a=document.createElement('a');a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='PDF 열기 ↗';slot.replaceChildren(a);if(popup)popup.location.replace(href);}catch(error){if(popup)popup.close();slot.textContent=error.message;}finally{b.disabled=false;}
    };
    async function save(button,published,edit=false){
      const version=authVersion,slot=article.querySelector('.publication-save-message');
      if(published&&!p.published&&!confirm('개인정보·결재자 서명·기밀정보 등이 제외된 공유용 PDF인지 확인하셨나요? 확인한 자료를 이용자 화면에 게시합니다.'))return;
      if(!published&&p.published&&!confirm('이 자료를 이용자 목록에서 숨길까요? 이미 발급된 PDF 링크는 최대 5분 동안 열릴 수 있습니다.'))return;
      button.disabled=true;slot.textContent='저장 중…';
      try{
        const reportMonth=edit?article.querySelector('.pub-month').value:p.report_month.slice(0,7);
        if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(reportMonth))throw Error('대상 월을 입력해 주세요.');
        const saved=await rpc('safetyon_save_monthly_result',{
          p_id:p.id,p_expected:p.updated_at,p_title:edit?article.querySelector('.pub-title').value:p.title,
          p_month:reportMonth+'-01',p_summary:edit?article.querySelector('.pub-summary').value:p.summary,
          p_published:published,p_reviewed:published&&!p.published
        });
        if(saved?.conflict)throw Error('다른 화면에서 자료를 변경했습니다. 자료 새로고침 후 다시 시도해 주세요.');
        if(version!==authVersion)return;
        if(await load(false,true))note(published?'게시 자료를 저장했습니다.':'비공개로 저장했습니다.');
      }catch(error){slot.textContent=error.message;}finally{button.disabled=false;}
    }
    article.querySelector('.publication-toggle').onclick=e=>save(e.currentTarget,!p.published);
    article.querySelector('.publication-save').onclick=e=>save(e.currentTarget,p.published,true);
  });
}
async function load(append=false, fresh=false){
  const version=authVersion;
  if(loadRequest){
    if(!fresh)return loadRequest;
    await loadRequest;
    if(version!==authVersion)return false;
    return load(append,true);
  }
  const start=append?offset:0;
  $('publicationRefresh').disabled=$('publicationAdminMore').disabled=true;
  note('등록된 자료를 불러오는 중…');
  const request=(async()=>{
    try{
      const d=await rpc('safetyon_list_monthly_results',{p_offset:start});
      if(version!==authVersion)return false;
      if(!Array.isArray(d?.rows))throw Error('목록 정보를 확인하지 못했습니다.');
      rows=append?[...rows,...d.rows]:d.rows;offset=start+d.rows.length;render();
      $('publicationAdminMore').hidden=!d.has_more;message.hidden=true;
      return true;
    }catch(error){
      if(version===authVersion){
        if(!rows.length)$('publicationAdminList').textContent='자료 목록을 표시하지 못했습니다.';
        note('목록을 불러오지 못했습니다: '+error.message,true);
      }
      return false;
    }
  })();
  loadRequest=request;
  try{return await request;}
  finally{if(loadRequest===request){loadRequest=null;$('publicationRefresh').disabled=$('publicationAdminMore').disabled=false;}}
}
$('publicationForm').onsubmit=async e=>{
  e.preventDefault();if(uploading)return;const version=authVersion,selected=file.files?.[0];
  if(!month.value||!title.value.trim())return note('대상 월과 제목을 입력해 주세요.',true);
  const client=window.__safetyAdminBridge?.getClient();
  if(!client)return note('관리자 로그인이 필요합니다.',true);
  const fields=[month,title,file,$('publicationSummary')];
  const details={p_title:title.value.trim(),p_month:month.value+'-01',p_summary:fields[3].value.trim()};
  uploading=true;$('publicationUpload').disabled=true;fields.forEach(el=>el.disabled=true);
  const id=crypto.randomUUID(),path=`${id}.pdf`;
  let uploaded=false,registered=false;
  try{
    const {mime}=await checkFile(selected,{pdfOnly:true,limit:RESULT_MAX_BYTES});
    if(version!==authVersion)return;
    note('PDF를 비공개로 등록하고 있습니다.');
    await uploadFile(client,RESULT_BUCKET,path,selected,mime); uploaded=true;
    if(version!==authVersion)return;
    const {error}=await client.rpc('safetyon_register_monthly_result',{p_id:id,...details});
    if(error)throw error;
    registered=true;
    if(version!==authVersion)return;
    file.value='';
    if(await load(false,true))note('비공개로 등록했습니다. PDF를 확인한 뒤 ‘공유용 PDF 게시’를 눌러 주세요.');
    else if(version===authVersion)note('PDF는 비공개로 등록됐습니다. 다시 등록하지 말고 목록 오류를 확인해 주세요. '+message.textContent,true);
  }catch(error){if(version===authVersion)note(error.message,true);}
  finally{
    // After failed registration this removes unlinked objects only; RLS protects linked PDFs.
    if(uploaded&&!registered)void client.storage.from(RESULT_BUCKET).remove([path]).catch(()=>{});
    uploading=false;$('publicationUpload').disabled=false;fields.forEach(el=>el.disabled=false);
  }
};
$('publicationRefresh').onclick=()=>load();$('publicationAdminMore').onclick=()=>load(true);
window.addEventListener('safety-admin-ready',()=>load());
window.addEventListener('safety-admin-logout',()=>{authVersion++;rows=[];offset=0;loadRequest=null;$('publicationAdminList').replaceChildren();$('publicationLoadedCount').textContent='';$('publicationAdminMore').hidden=true;$('publicationForm').reset();file.value='';month.value=koreanDate().slice(0,7);message.hidden=true;});
if(window.__safetyAdminBridge?.getClient())void load();
