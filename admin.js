const API_URL = "https://akhasongbook-api.sactvakha.workers.dev";
let adminPassword = "";
let allSongs = [];
let allUsers = [];
let currentAdminView = 'dashboard';
let adminScrollPositions = {};
let savedEditorRange = null;

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseDateLocal(str) {
  if (!str || str === "รอตรวจสอบ") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function formatLocalDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

window.addEventListener('beforeunload', () => {
  sessionStorage.setItem('adminScrollTemp', window.scrollY);
});

window.onload = () => {
  const savedCat = sessionStorage.getItem('adminCatTemp');
  if(savedCat) { currentAdminCategory = savedCat; }

  const savedPass = sessionStorage.getItem('adminPassTemp');
  if(savedPass) { adminPassword = savedPass; fetchAllData(); } 
  else { document.getElementById('loader').classList.add('hidden'); document.getElementById('view-login').classList.remove('hidden'); }
  
  setupEditorPaste();
  setupSelectionTracking();
};

// ================= ระบบจดจำตำแหน่งคลุมดำข้อความ =================
function saveCurrentEditorSelection() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    const activeEditor = document.getElementById('form-lyrics-old').classList.contains('hidden') 
                          ? document.getElementById('form-lyrics-new') 
                          : document.getElementById('form-lyrics-old');
    if (activeEditor && activeEditor.contains(range.commonAncestorContainer)) {
      if (!range.collapsed) {
        savedEditorRange = range.cloneRange();
      }
    }
  }
}

function setupSelectionTracking() {
  ['form-lyrics-old', 'form-lyrics-new'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('mouseup', saveCurrentEditorSelection);
      el.addEventListener('keyup', saveCurrentEditorSelection);
      el.addEventListener('touchend', saveCurrentEditorSelection);
    }
  });
  document.addEventListener('selectionchange', saveCurrentEditorSelection);
}

// ================= ระบบ Paste รูปภาพลงในช่องเนื้อเพลง =================
function setupEditorPaste() {
  const editors = [document.getElementById('form-lyrics-old'), document.getElementById('form-lyrics-new')];
  
  editors.forEach(editor => {
    if(!editor) return;
    editor.addEventListener('paste', async (e) => {
      const items = (e.clipboardData || e.originalEvent.clipboardData).items;
      
      for (let index in items) {
        const item = items[index];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          e.preventDefault(); 
          const blob = item.getAsFile();
          if(!blob) continue;
          
          showToast("กำลังอัปโหลดรูปภาพที่วาง...", "warning");
          
          const formData = new FormData();
          formData.append("action", "uploadAdminFile"); 
          formData.append("password", adminPassword); 
          formData.append("fileType", "image"); 
          formData.append("extension", blob.type.split('/')[1] || 'png'); 
          formData.append("file", blob); 
          
          try {
            const response = await fetch(API_URL, { method: 'POST', body: formData });
            const res = await response.json();
            if(res.status === 'success') {
              showToast("อัปโหลดและแทรกรูปสำเร็จ!", "success");
              editor.focus();
              const imgHtml = `<br><img src="${escapeHtml(res.url)}" style="max-width:100%; border-radius:10px; margin:10px 0; box-shadow: 0 4px 10px rgba(0,0,0,0.1);"><br>`;
              document.execCommand('insertHTML', false, imgHtml);
            } else {
              showToast(res.msg, "error");
            }
          } catch (err) {
            showToast("อัปโหลดไม่สำเร็จ: " + err.message, "error");
          }
        }
      }
    });
  });
}
// =================================================================

async function fetchAPI(action, params = {}) {
  const payload = { action: action, password: adminPassword, ...params };
  try {
    const response = await fetch(API_URL, { method: 'POST', body: JSON.stringify(payload) });
    const data = await response.json();
    if(data.status === 'error' && data.msg === 'รหัสผ่านผู้ดูแลระบบไม่ถูกต้อง') { logout(); throw new Error(data.msg); }
    return data;
  } catch (error) { throw error; }
}

function loginAdmin() {
  const pass = document.getElementById('admin-pass').value;
  if(!pass) return;
  document.getElementById('loader').classList.remove('hidden');
  adminPassword = pass;
  fetchAPI('getAllUsers') 
  .then(res => {
    if(res.status === 'success') {
      sessionStorage.setItem('adminPassTemp', pass);
      fetchAllData();
    } else {
      showToast(res.msg, "error"); document.getElementById('loader').classList.add('hidden'); adminPassword = "";
    }
  }).catch(e => { showToast(e.message, "error"); document.getElementById('loader').classList.add('hidden'); adminPassword = ""; });
}

function fetchAllData() {
  document.getElementById('loader').classList.remove('hidden');
  document.getElementById('loader-text').innerText = "กำลังโหลดข้อมูลระบบ...";
  document.getElementById('view-login').classList.add('hidden');
  
  Promise.all([
    fetchAPI('getAllUsers'), 
    fetchAPI('getAllSongsAdmin'),
    fetchAPI('getPaymentSettings')
  ]).then(results => {
      const resUsers = results[0];
      const resSongs = results[1];
      const resSettings = results[2];
      
      if(resUsers.status === 'success') allUsers = resUsers.users || [];
      if(resSongs.status === 'success') {
        allSongs = resSongs.songs || [];
        allSongs.sort((a, b) => (a.ID || "").localeCompare((b.ID || ""), undefined, { numeric: true }));
        populateArtistDatalist(); 
      }
      
      if(resSettings && resSettings.status === 'success') {
        const s = resSettings.settings;
        document.getElementById('setting-bank-name').value = s.bank_name || '';
        document.getElementById('setting-bank-number').value = s.bank_number || '';
        document.getElementById('setting-qr-image').value = s.qr_image || '';
        document.getElementById('setting-qr-preview').src = s.qr_image || 'my-qr.jpg';
      }
      
      showToast("เข้าสู่ระบบแอดมินสำเร็จ");
      document.getElementById('app').classList.remove('hidden');
      document.getElementById('main-bottom-nav').classList.remove('hidden');
      switchView('dashboard');
      document.getElementById('loader').classList.add('hidden');
      
      filterAdminCat(currentAdminCategory);

      const savedScroll = sessionStorage.getItem('adminScrollTemp');
      if (savedScroll) {
         setTimeout(() => { window.scrollTo(0, parseInt(savedScroll)); sessionStorage.removeItem('adminScrollTemp'); }, 100);
      }

  }).catch(err => {
      showToast("โหลดข้อมูลล้มเหลว: " + err.message, "error");
      document.getElementById('loader').classList.add('hidden');
  });
}

function refreshAdminData(targetView = null) {
  document.getElementById('loader').classList.remove('hidden');
  document.getElementById('loader-text').innerText = "กำลังซิงค์ข้อมูลล่าสุด...";

  Promise.all([
    fetchAPI('getAllUsers'),
    fetchAPI('getAllSongsAdmin'),
    fetchAPI('getPaymentSettings')
  ]).then(results => {
      if(results[0].status === 'success') allUsers = results[0].users || [];
      if(results[1].status === 'success') {
        allSongs = results[1].songs || [];
        allSongs.sort((a, b) => (a.ID || "").localeCompare((b.ID || ""), undefined, { numeric: true }));
        populateArtistDatalist();
      }
      if(results[2] && results[2].status === 'success') {
        const s = results[2].settings;
        document.getElementById('setting-bank-name').value = s.bank_name || '';
        document.getElementById('setting-bank-number').value = s.bank_number || '';
        document.getElementById('setting-qr-image').value = s.qr_image || '';
        document.getElementById('setting-qr-preview').src = s.qr_image || 'my-qr.jpg';
      }
      
      document.getElementById('loader').classList.add('hidden');

      if(targetView) {
          switchView(targetView);
      } else {
          if(currentAdminView === 'dashboard') filterAdminCat(currentAdminCategory);
          if(currentAdminView === 'users') renderUsers();
      }
  }).catch(err => {
      document.getElementById('loader').classList.add('hidden');
      showToast("อัปเดตข้อมูลล้มเหลว", "error");
  });
}

function populateArtistDatalist() {
  const datalist = document.getElementById('artist-list');
  if (!datalist) return;
  
  const artistSet = new Set();
  allSongs.forEach(song => {
    if (song.Artist && song.Artist.trim() !== "") {
      artistSet.add(song.Artist.trim());
    }
  });

  datalist.innerHTML = Array.from(artistSet).sort().map(artist => `<option value="${escapeHtml(artist)}"></option>`).join('');
}

function updateBottomNav(view) {
  const nav = document.getElementById('main-bottom-nav');
  nav.classList.add('justify-center');
  nav.innerHTML = `
    <div class="nav-item ${view==='dashboard'||view==='admin-form'?'active':''}" onclick="switchView('dashboard')"><i class="fa-solid fa-music"></i><span>จัดการเพลง</span></div>
    <div class="nav-item ${view==='users'||view==='user-form'?'active':''}" onclick="switchView('users')"><i class="fa-solid fa-users"></i><span>จัดการผู้ใช้</span></div>
    <div class="nav-item ${view==='settings'?'active':''}" onclick="switchView('settings')"><i class="fa-solid fa-gear"></i><span>ตั้งค่า</span></div>
    <div class="nav-item" onclick="logout()" style="color:var(--danger)"><i class="fa-solid fa-right-from-bracket"></i><span>ออกระบบ</span></div>
  `;
}

function switchView(view) {
  adminScrollPositions[currentAdminView] = window.scrollY;

  ['view-dashboard', 'view-admin-form', 'view-users', 'view-user-form', 'view-settings'].forEach(v => document.getElementById(v).classList.add('hidden'));
  document.getElementById('view-' + view).classList.remove('hidden');
  
  updateBottomNav(view);
  if(view === 'dashboard') filterAdminCat(currentAdminCategory);
  if(view === 'users') renderUsers();

  if (view === 'admin-form' || view === 'user-form' || view === 'settings') {
    window.scrollTo(0, 0);
  } else {
    setTimeout(() => {
      window.scrollTo(0, adminScrollPositions[view] || 0);
    }, 10);
  }

  currentAdminView = view;
}

function logout() { sessionStorage.removeItem('adminPassTemp'); location.reload(); }

let currentAdminCategory = 'ALL';
function filterAdminCat(cat) {
  currentAdminCategory = cat;
  sessionStorage.setItem('adminCatTemp', cat);
  document.querySelectorAll('.admin-cat-btn').forEach(btn => {
    btn.classList.remove('active');
    if(btn.getAttribute('data-cat') === cat) btn.classList.add('active');
  });
  renderSongs();
}

function renderSongs() {
  const q = document.getElementById('song-search').value.toLowerCase();
  const sortVal = document.getElementById('sort-songs') ? document.getElementById('sort-songs').value : 'id_asc';

  let results = allSongs.filter(s => {
    const matchSearch = (s.Title||"").toLowerCase().includes(q) || (s.ID||"").toLowerCase().includes(q);
    const matchCat = (currentAdminCategory === 'ALL') || (s.Category === currentAdminCategory);
    return matchSearch && matchCat;
  });
  
  if (sortVal === 'play_desc') {
    results.sort((a, b) => (b.PlayCount || 0) - (a.PlayCount || 0)); 
  } else {
    results.sort((a, b) => (a.ID || "").localeCompare((b.ID || ""), undefined, { numeric: true })); 
  }
  
  document.getElementById('song-list').innerHTML = results.map(s => `
    <div class="song-item" onclick="openAdminForm('${escapeHtml(s.ID)}')">
      <div class="s-id">${escapeHtml(s.ID)}</div>
      <div class="s-info"><div class="s-title">${escapeHtml(s.Title||'-')}</div><div class="s-meta">${escapeHtml(s.Category)} | 🎧 ฟัง ${s.PlayCount || 0} ครั้ง</div></div>
      <div class="quick-actions" onclick="event.stopPropagation();">
        <button class="btn-quick edit" onclick="openAdminForm('${escapeHtml(s.ID)}')"><i class="fa-solid fa-pen"></i></button>
        <button class="btn-quick del" onclick="deleteSong('${escapeHtml(s.ID)}')"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>
  `).join('');
}
function searchSongs() { renderSongs(); }

function openAdminForm(id = null) {
  const editorOld = document.getElementById('form-lyrics-old'); 
  const editorNew = document.getElementById('form-lyrics-new');
  
  document.querySelectorAll('.editor-select').forEach(select => select.value = "");

  if(id) {
    const s = allSongs.find(x => x.ID === id);
    if (!s) return showToast("ไม่พบข้อมูลเพลง", "error");
    document.getElementById('form-id').value = s.ID; 
    document.getElementById('form-cat').value = s.Category; 
    document.getElementById('form-title').value = s.Title; 
    document.getElementById('form-eng-title').value = s.EnglishTitle || ""; 
    document.getElementById('form-artist').value = s.Artist || ""; 
    document.getElementById('form-author').value = s.Author || ""; 
    document.getElementById('form-chords').value = s.Chords || ""; 
    document.getElementById('form-notation').value = s.Notation || ""; 
    document.getElementById('form-audio').value = s.AudioUrl || ""; 
    document.getElementById('form-link').value = s.ExternalLink || ""; 
    document.getElementById('form-image').value = s.ImageUrl || ""; 
    document.getElementById('form-inspiration').value = s.Inspiration || ""; 
    editorOld.innerHTML = s.Lyrics || ""; 
    editorNew.innerHTML = s.LyricsNew || ""; 
    document.getElementById('admin-title').innerText = "✏️ แก้ไข: " + s.ID;
  } else {
    document.getElementById('form-id').value = ""; 
    document.getElementById('form-title').value = ""; 
    document.getElementById('form-eng-title').value = ""; 
    document.getElementById('form-artist').value = "";
    document.getElementById('form-author').value = "";
    document.getElementById('form-chords').value = ""; 
    document.getElementById('form-notation').value = ""; 
    document.getElementById('form-audio').value = ""; 
    document.getElementById('form-link').value = ""; 
    document.getElementById('form-image').value = "";
    document.getElementById('form-inspiration').value = ""; 
    editorOld.innerHTML = ""; 
    editorNew.innerHTML = ""; 
    document.getElementById('admin-title').innerText = "➕ เพิ่มเพลงใหม่";
    
    if(currentAdminCategory !== 'ALL') {
        document.getElementById('form-cat').value = currentAdminCategory;
    } else {
        document.getElementById('form-cat').value = "เพลงชีวิตคริสเตียนอาข่า";
    }
  }
  switchView('admin-form');
}

function getCleanText(html) {
    if (!html) return "";
    let tmp = document.createElement("DIV");
    tmp.innerHTML = html;
    return (tmp.textContent || tmp.innerText || "").replace(/\s+/g, '').toLowerCase();
}

function saveSong() {
  const d = { 
      ID: document.getElementById('form-id').value, 
      Title: document.getElementById('form-title').value.trim(), 
      Category: document.getElementById('form-cat').value, 
      Language: "Akha", 
      Artist: document.getElementById('form-artist').value.trim(), 
      Author: document.getElementById('form-author').value.trim(), 
      Chords: document.getElementById('form-chords').value.trim(), 
      Lyrics: document.getElementById('form-lyrics-old').innerHTML, 
      LyricsNew: document.getElementById('form-lyrics-new').innerHTML, 
      Inspiration: document.getElementById('form-inspiration').value.trim(), 
      Notation: document.getElementById('form-notation').value.trim(), 
      AudioUrl: document.getElementById('form-audio').value.trim(), 
      ExternalLink: document.getElementById('form-link').value.trim(), 
      EnglishTitle: document.getElementById('form-eng-title').value.trim(), 
      ImageUrl: document.getElementById('form-image').value.trim() 
  };
  
  if(!d.Title) return showToast("กรอกชื่อเพลงด้วยครับ", "warning");

  const lyricsOldClean = getCleanText(d.Lyrics);
  const lyricsNewClean = getCleanText(d.LyricsNew);

  const duplicate = allSongs.find(s => {
      if (s.ID === d.ID) return false;
      if (s.Title && s.Title.trim().toLowerCase() === d.Title.toLowerCase()) return true;

      const sOldClean = getCleanText(s.Lyrics);
      const sNewClean = getCleanText(s.LyricsNew);

      if (lyricsOldClean !== "" && sOldClean === lyricsOldClean) return true;
      if (lyricsNewClean !== "" && sNewClean === lyricsNewClean) return true;

      return false;
  });

  if (duplicate) {
      return showToast(`❌ มีเพลงนี้อยู่แล้ว (ซ้ำกับรหัส: ${duplicate.ID})`, "error");
  }

  const btnSave = document.getElementById('btn-save-top');
  const originalText = btnSave.innerHTML;
  btnSave.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> กำลังบันทึก...';
  btnSave.disabled = true;
  
  fetchAPI('saveSong', { data: d }).then(res => {
    showToast(res.msg); 
    btnSave.innerHTML = originalText;
    btnSave.disabled = false;
    refreshAdminData('dashboard');
  }).catch(e => { 
    showToast(e.message, "error"); 
    btnSave.innerHTML = originalText;
    btnSave.disabled = false; 
  });
}

function deleteSong(id) { 
    if(confirm(`ลบเพลง ${id}?`)) { 
        document.getElementById('loader').classList.remove('hidden');
        fetchAPI('deleteSong', { id: id }).then(res => { 
            showToast(res.msg); 
            refreshAdminData(); 
        }); 
    } 
}

function switchAdminLyricView(type) {
  document.getElementById('btn-edit-lyric-old').classList.remove('active'); document.getElementById('btn-edit-lyric-new').classList.remove('active'); document.getElementById('btn-edit-lyric-'+type).classList.add('active');
  if(type === 'old') { 
    document.getElementById('form-lyrics-old').classList.remove('hidden'); document.getElementById('form-lyrics-new').classList.add('hidden'); 
  } else { 
    document.getElementById('form-lyrics-old').classList.add('hidden'); document.getElementById('form-lyrics-new').classList.remove('hidden'); 
  }
}

function formatTextAdmin(command, value = null) {
  let selection = window.getSelection();
  if ((!selection || !selection.rangeCount || selection.isCollapsed) && savedEditorRange) {
    try {
      selection.removeAllRanges();
      selection.addRange(savedEditorRange.cloneRange());
    } catch(e) {}
  }

  document.execCommand('styleWithCSS', false, true);
  document.execCommand(command, false, value);
  
  const editorOld = document.getElementById('form-lyrics-old');
  const editorNew = document.getElementById('form-lyrics-new');
  
  [editorOld, editorNew].forEach(editor => {
    if (!editor.classList.contains('hidden')) {
      const fontSizes = editor.querySelectorAll('font[size]');
      fontSizes.forEach(f => {
        const sizeMap = { '1':'0.85rem', '2':'1rem', '3':'1.2rem', '4':'1.5rem', '5':'1.8rem', '6':'2.2rem', '7':'2.8rem' };
        const span = document.createElement('span');
        span.style.fontSize = sizeMap[f.getAttribute('size')] || '1.2rem';
        span.innerHTML = f.innerHTML;
        f.replaceWith(span);
      });
      const fontFaces = editor.querySelectorAll('font[face]');
      fontFaces.forEach(f => {
        const span = document.createElement('span');
        span.style.fontFamily = f.getAttribute('face');
        span.innerHTML = f.innerHTML;
        f.replaceWith(span);
      });
    }
  });
  saveCurrentEditorSelection();
}

function applyCustomStyle(property, value) {
  if (!value) return;
  
  let selection = window.getSelection();
  if ((!selection || !selection.rangeCount || selection.isCollapsed) && savedEditorRange) {
    try {
      selection.removeAllRanges();
      selection.addRange(savedEditorRange.cloneRange());
      selection = window.getSelection();
    } catch(e) {}
  }

  if (!selection.rangeCount || selection.isCollapsed) { 
    return showToast("กรุณาคลุมดำข้อความที่ต้องการปรับรูปแบบก่อนครับ", "warning"); 
  }

  let finalValue = value;
  if (property === 'fontSize') finalValue = value + 'pt';

  const marker = 'MARKER' + Date.now();
  document.execCommand('styleWithCSS', false, true);
  document.execCommand('fontName', false, marker);

  const activeEditor = document.getElementById('form-lyrics-old').classList.contains('hidden') ? document.getElementById('form-lyrics-new') : document.getElementById('form-lyrics-old');
  const elements = activeEditor.querySelectorAll(`font[face="${marker}"], span[style*="${marker}"]`);

  elements.forEach(el => {
    if (property === 'lineHeight') {
        let blockParent = el.closest('div, p');
        if (blockParent && activeEditor.contains(blockParent) && blockParent !== activeEditor) {
            blockParent.style.lineHeight = finalValue;
            blockParent.querySelectorAll('*').forEach(child => { if(child.style) child.style.lineHeight = ''; });
        } else {
            const div = document.createElement('div');
            div.style.lineHeight = finalValue; div.innerHTML = el.innerHTML;
            div.querySelectorAll('*').forEach(child => { if(child.style) child.style.lineHeight = ''; });
            el.replaceWith(div); return; 
        }
    }
    const span = document.createElement('span');
    if (el.tagName.toLowerCase() === 'span') {
        let css = el.style.cssText;
        css = css.replace(new RegExp(`font-family:\\s*["']?${marker}["']?;?`, 'gi'), '');
        span.style.cssText = css;
    }
    span.style[property] = finalValue; span.innerHTML = el.innerHTML;
    span.querySelectorAll('*').forEach(child => {
        if (child.style) { child.style[property] = ''; }
        if (property === 'fontSize') {
            if (child.style) child.style.fontSize = ''; 
            if (child.tagName.toLowerCase() === 'font') child.removeAttribute('size'); 
            if (child.tagName.toLowerCase() === 'small' || child.tagName.toLowerCase() === 'big') { child.style.fontSize = 'inherit'; }
        }
    });
    el.replaceWith(span);
  });
  activeEditor.normalize();
  saveCurrentEditorSelection();
}

function renderUsers() {
  const q = document.getElementById('user-search').value.toLowerCase();
  const results = allUsers.filter(u => {
    const phone = (u.Phone || "").toLowerCase(); const name = (u.Name || "").toLowerCase(); const exp = (u.ExpiryDate || "").toLowerCase(); const status = (u.Status || "").toLowerCase();
    const pkg = (u.Package || "").toLowerCase();
    let statusThai = "";
    if (status === "pending_new") statusThai = "รอตรวจสอบ สมัครใหม่";
    else if (status === "pending_renew") statusThai = "รอตรวจสอบ ต่ออายุ";
    else if (status === "rejected") statusThai = "ปฏิเสธสลิป";
    return phone.includes(q) || name.includes(q) || exp.includes(q) || status.includes(q) || statusThai.includes(q) || pkg.includes(q);
  });

  document.getElementById('user-list').innerHTML = results.map(u => {
    let statusText = `หมดอายุ: ${escapeHtml(u.ExpiryDate)}`;
    let statusColor = "var(--primary)";
    
    if (u.Status === "pending_renew") {
        statusText = `รอตรวจสอบสลิป (ต่ออายุ) | เดิม: ${u.ExpiryDate !== "รอตรวจสอบ" ? escapeHtml(u.ExpiryDate) : '-'}`;
        statusColor = "#f59e0b";
    } else if (u.Status === "pending_new") {
        statusText = "รอตรวจสอบสลิป (สมัครใหม่)";
        statusColor = "#f59e0b";
    } else if (u.Status === "rejected") {
        statusText = "❌ ปฏิเสธสลิปแล้ว (รอผู้ใช้ส่งใหม่)";
        statusColor = "var(--danger)";
    } else if (u.ExpiryDate === "รอตรวจสอบ" || !u.ExpiryDate) {
        statusText = "รอตรวจสอบ";
        statusColor = "#f59e0b";
    }

    let slip = u.SlipUrl ? `<a href="${escapeHtml(u.SlipUrl)}" target="_blank" style="color:#10b981; font-size:0.8rem; margin-left:5px;"><i class="fa-solid fa-image"></i> สลิป</a>` : '';
    let pkgBadge = u.Package ? `<span style="background:rgba(37,99,235,0.08); color:var(--primary); padding:2px 8px; border-radius:6px; font-size:0.75rem; font-weight:600; margin-left:6px;"><i class="fa-solid fa-tag"></i> ${escapeHtml(u.Package)}</span>` : '';

    return `<div class="song-item">
      <div class="s-info">
        <div class="s-title">${escapeHtml(u.Name||'ไม่มีชื่อ')} <span style="font-size:0.8rem; color:var(--text-muted);">(รอบ: ${u.RenewCount||1})</span> ${pkgBadge}</div>
        <div class="s-eng-title"><i class="fa-solid fa-phone"></i> ${escapeHtml(u.Phone)} | <i class="fa-solid fa-key"></i> ${escapeHtml(u.PIN)}</div>
        <div class="s-meta" style="color:${statusColor}; font-weight:600;">${statusText} ${slip}</div>
      </div>
      <div class="quick-actions">
        <button class="btn-quick edit" onclick="openUserForm('${escapeHtml(u.Phone)}')"><i class="fa-solid fa-pen"></i></button>
        <button class="btn-quick del" onclick="deleteUser('${escapeHtml(u.Phone)}')"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>`;
  }).join('');
}
function searchUsers() { renderUsers(); }

function openUserForm(phone = null) {
  if(phone) { 
    let u = allUsers.find(x => x.Phone === phone);
    if (!u) return showToast("ไม่พบข้อมูลผู้ใช้", "error");
    document.getElementById('form-user-is-edit').value = "true"; 
    
    let cCode = "+other";
    let localP = u.Phone;
    if (u.Phone.startsWith('0')) { cCode = "+66"; localP = u.Phone.substring(1); } 
    else if (u.Phone.startsWith('+66')) { cCode = "+66"; localP = u.Phone.substring(3); } 
    else if (u.Phone.startsWith('+95')) { cCode = "+95"; localP = u.Phone.substring(3); } 
    else if (u.Phone.startsWith('+86')) { cCode = "+86"; localP = u.Phone.substring(3); } 
    else if (u.Phone.startsWith('+856')) { cCode = "+856"; localP = u.Phone.substring(4); }
    else if (u.Phone.startsWith('+')) { cCode = "+other"; localP = u.Phone.substring(1); }
    
    document.getElementById('form-user-country').value = cCode;
    document.getElementById('form-user-country').disabled = true; 
    document.getElementById('form-user-phone').value = localP; 
    document.getElementById('form-user-phone').disabled = true; 
    document.getElementById('form-user-phone').dataset.originalPhone = u.Phone;

    document.getElementById('form-user-pin').value = u.PIN; 
    document.getElementById('form-user-name').value = u.Name || ""; 
    document.getElementById('form-user-count').value = u.RenewCount || 1;
    
    document.getElementById('form-user-package').innerText = u.Package || "ไม่ได้ระบุ (หรือเป็นสมาชิกรุ่นก่อนหน้า)";

    const expDateObj = parseDateLocal(u.ExpiryDate);
    document.getElementById('form-user-expiry').value = expDateObj ? formatLocalDate(expDateObj) : "";
    
    if(u.SlipUrl) { 
        document.getElementById('form-user-slip-box').classList.remove('hidden'); 
        document.getElementById('form-user-slip-link').href = u.SlipUrl; 
    } else { 
        document.getElementById('form-user-slip-box').classList.add('hidden'); 
    }
    
    document.getElementById('user-form-title').innerText = "แก้ไข / อนุมัติ";
  } else { 
    document.getElementById('form-user-is-edit').value = "false"; 
    document.getElementById('form-user-country').disabled = false;
    document.getElementById('form-user-country').value = "+66";
    document.getElementById('form-user-phone').value = ""; 
    document.getElementById('form-user-phone').disabled = false; 
    document.getElementById('form-user-phone').dataset.originalPhone = "";
    document.getElementById('form-user-pin').value = ""; 
    document.getElementById('form-user-name').value = ""; 
    document.getElementById('form-user-expiry').value = ""; 
    document.getElementById('form-user-count').value = 1; 
    document.getElementById('form-user-package').innerText = "เพิ่มโดยแอดมิน";
    document.getElementById('form-user-slip-box').classList.add('hidden'); 
    document.getElementById('user-form-title').innerText = "เพิ่มผู้ใช้ใหม่";
  }
  switchView('user-form');
}

function addDaysToExpiry(days) {
  let v = document.getElementById('form-user-expiry').value;
  let d = parseDateLocal(v) || new Date();
  d.setDate(d.getDate() + days);
  document.getElementById('form-user-expiry').value = formatLocalDate(d);
}

function formatAndValidateAdminPhone() {
    const country = document.getElementById('form-user-country').value;
    let rawPhone = document.getElementById('form-user-phone').value.replace(/\D/g, ''); 
    
    if(!rawPhone) return { error: "กรุณากรอกเบอร์โทรศัพท์" };
    
    let p = rawPhone.replace(/^0+/, ''); 
    
    if (country === '+66') {
        if (!/^[689]\d{8}$/.test(p)) return { error: "เบอร์ไทยต้องมี 9 หลัก (ไม่ต้องพิมพ์เลข 0)" };
        return { phone: '0' + p };
    } else if (country === '+95') {
        if (!/^9\d{7,9}$/.test(p)) return { error: "เบอร์พม่าไม่ถูกต้อง (เช่น 9xxxxxxx ไม่ต้องใส่ 0)" };
        return { phone: country + p };
    } else if (country === '+86') {
        if (!/^1[3-9]\d{9}$/.test(p)) return { error: "เบอร์จีนไม่ถูกต้อง (ต้องมี 11 หลัก)" };
        return { phone: country + p };
    } else if (country === '+856') {
        if (p.length < 8) return { error: "เบอร์ลาวไม่ถูกต้อง" };
        return { phone: country + p };
    } else if (country === '+other') {
        if (p.length < 7) return { error: "เบอร์โทรศัพท์สั้นเกินไป (กรุณาใส่รหัสประเทศด้วย)" };
        return { phone: '+' + p };
    } else {
        if (p.length < 7) return { error: "เบอร์โทรศัพท์สั้นเกินไป" };
        return { phone: country + p };
    }
}

function saveUser() {
  const isEdit = document.getElementById('form-user-is-edit').value === "true";
  let finalPhone = "";

  if (!isEdit) {
      const phoneData = formatAndValidateAdminPhone();
      if(phoneData.error) { showToast(phoneData.error, "warning"); return; }
      finalPhone = phoneData.phone;
  } else {
      finalPhone = document.getElementById('form-user-phone').dataset.originalPhone;
  }

  const existingUser = allUsers.find(x => x.Phone === finalPhone);
  const userPkg = existingUser ? (existingUser.Package || "") : (document.getElementById('form-user-package').innerText || "เพิ่มโดยแอดมิน");
  const expiryVal = document.getElementById('form-user-expiry').value;

  let finalStatus = expiryVal ? 'active' : 'pending_new';
  if (isEdit && existingUser && existingUser.Status === 'pending_renew') {
    const oldExpObj = parseDateLocal(existingUser.ExpiryDate);
    const oldExpFormatted = oldExpObj ? formatLocalDate(oldExpObj) : "";
    if (!expiryVal || expiryVal === oldExpFormatted) {
      finalStatus = 'pending_renew';
    }
  }

  const d = { 
    Phone: finalPhone, 
    PIN: document.getElementById('form-user-pin').value.trim(), 
    Name: document.getElementById('form-user-name').value.trim(), 
    ExpiryDate: expiryVal, 
    RenewCount: parseInt(document.getElementById('form-user-count').value) || 1, 
    Status: finalStatus,
    Package: userPkg
  };
  
  if(!d.PIN) return showToast("กรุณากรอก PIN ด้วยครับ", "warning");

  document.getElementById('loader').classList.remove('hidden');
  fetchAPI('saveUser', { userData: d, isEdit: isEdit }).then(res => { showToast(res.msg); refreshAdminData('users'); });
}

function rejectUserSlip() {
  const phone = document.getElementById('form-user-phone').dataset.originalPhone;
  if(!phone) return;
  if(confirm(`ยืนยันการปฏิเสธสลิปของเบอร์ ${phone}?\n(รูปสลิปจะถูกลบทิ้งถาวร และผู้ใช้จะต้องส่งสลิปใหม่)`)) {
      document.getElementById('loader').classList.remove('hidden');
      fetchAPI('rejectUser', { phone: phone }).then(res => {
          showToast(res.msg);
          refreshAdminData('users');
      }).catch(e => {
          showToast(e.message, "error");
          document.getElementById('loader').classList.add('hidden');
      });
  }
}

function deleteUser(phone) { 
    if(confirm(`ลบเบอร์ ${phone}?`)) { 
        document.getElementById('loader').classList.remove('hidden'); fetchAPI('deleteUser', { phone: phone }).then(res => { showToast(res.msg); refreshAdminData(); }); 
    } 
}

function showToast(msg, type="success") {
  const toast = document.getElementById('toast');
  toast.style.background = type === "error" ? "var(--danger)" : type === "warning" ? "#f59e0b" : "var(--primary)";
  toast.innerHTML = `<i class="fa-solid fa-circle-check"></i> <span>${escapeHtml(msg)}</span>`;
  toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 3000);
}

async function uploadMedia(event, targetId, fileType) {
  const file = event.target.files[0]; if(!file) return; 
  showToast("กำลังอัปโหลดไฟล์...", "warning");
  
  const formData = new FormData();
  formData.append("action", "uploadAdminFile"); 
  formData.append("password", adminPassword); 
  formData.append("fileType", fileType); 
  formData.append("extension", file.name.split('.').pop()); 
  formData.append("file", file); 
  
  try {
    const response = await fetch(API_URL, { method: 'POST', body: formData });
    const res = await response.json();
    if(res.status === 'success') { 
        document.getElementById(targetId).value = res.url; 
        showToast("อัปโหลดสำเร็จ!", "success"); 
        
        if(fileType === 'image') {
            const activeEditor = document.getElementById('form-lyrics-old').classList.contains('hidden') 
                                    ? document.getElementById('form-lyrics-new') 
                                    : document.getElementById('form-lyrics-old');
            activeEditor.focus();
            const imgHtml = `<br><img src="${escapeHtml(res.url)}" style="max-width:100%; border-radius:10px; margin:10px 0; box-shadow: 0 4px 10px rgba(0,0,0,0.1);"><br>`;
            document.execCommand('insertHTML', false, imgHtml);
        }
        
    } else { 
        showToast(res.msg, "error"); 
    }
  } catch (err) { 
      showToast("อัปโหลดไม่สำเร็จ: " + err.message, "error"); 
  }
}

let mediaRecorder; let audioChunks = []; let isRecording = false; let recordedBlob = null; 
async function toggleRecording() {
  try {
    const btn = document.getElementById('btn-record-audio'); const icon = btn.querySelector('i'); const previewBox = document.getElementById('audio-preview-box');
    previewBox.classList.add('hidden'); document.getElementById('audio-preview-element').src = ""; recordedBlob = null;
    if (!isRecording) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { alert("เบราว์เซอร์ของคุณไม่รองรับ"); return; }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      let options = {}; if (MediaRecorder.isTypeSupported('audio/webm')) options = { mimeType: 'audio/webm' }; else if (MediaRecorder.isTypeSupported('audio/mp4')) options = { mimeType: 'audio/mp4' };
      mediaRecorder = new MediaRecorder(stream, options); audioChunks = []; mediaRecorder.start(); isRecording = true;
      btn.style.background = "var(--danger)"; btn.classList.add('recording-pulse'); icon.classList.remove('fa-microphone'); icon.classList.add('fa-stop');
      showToast("🔴 กำลังบันทึกเสียง... กดอีกครั้งเพื่อหยุด", "warning");
      mediaRecorder.addEventListener("dataavailable", event => { if (event.data.size > 0) audioChunks.push(event.data); });
      mediaRecorder.addEventListener("stop", () => {
        const mimeType = mediaRecorder.mimeType || 'audio/mp4'; recordedBlob = new Blob(audioChunks, { type: mimeType });
        document.getElementById('audio-preview-element').src = URL.createObjectURL(recordedBlob);
        previewBox.classList.remove('hidden'); previewBox.style.display = "flex"; showToast("หยุดบันทึกแล้ว", "success"); stream.getTracks().forEach(track => track.stop()); 
      });
    } else {
      if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
      isRecording = false; btn.style.background = "#ef4444"; btn.classList.remove('recording-pulse'); icon.classList.remove('fa-stop'); icon.classList.add('fa-microphone');
    }
  } catch (err) { alert("ไม่สามารถเข้าถึงไมโครโฟนได้: " + err.message); }
}

async function uploadRecordedAudio() {
  if (!recordedBlob) { showToast("ไม่พบไฟล์เสียง", "error"); return; }
  showToast("กำลังอัปโหลดเสียง...", "warning");
  const ext = recordedBlob.type.includes('mp4') ? 'm4a' : recordedBlob.type.includes('webm') ? 'webm' : 'mp3';
  const formData = new FormData(); formData.append("action", "uploadAdminFile"); formData.append("password", adminPassword); formData.append("fileType", "audio"); formData.append("extension", ext); formData.append("file", recordedBlob, "record." + ext); 
  try {
    const response = await fetch(API_URL, { method: 'POST', body: formData });
    const res = await response.json();
    if(res.status === 'success') {
      document.getElementById('form-audio').value = res.url; showToast("อัปโหลดสำเร็จ!", "success"); document.getElementById('audio-preview-box').classList.add('hidden'); document.getElementById('audio-preview-element').src = "";
    } else { showToast(res.msg, "error"); }
  } catch (err) { showToast("อัปโหลดไม่สำเร็จ: " + err.message, "error"); }
}
function cancelRecordedAudio() { recordedBlob = null; document.getElementById('audio-preview-element').src = ""; document.getElementById('audio-preview-box').classList.add('hidden'); showToast("ลบทิ้งแล้ว", "success"); }

function saveSystemSettings() {
  const bankName = document.getElementById('setting-bank-name').value.trim();
  const bankNum = document.getElementById('setting-bank-number').value.trim();
  const qrImg = document.getElementById('setting-qr-image').value.trim();
  
  if(!bankName || !bankNum || !qrImg) { return showToast("กรุณากรอกข้อมูลให้ครบถ้วน", "warning"); }
  
  const btn = document.getElementById('btn-save-settings');
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> กำลังบันทึก...';
  btn.disabled = true;
  
  const settings = { bank_name: bankName, bank_number: bankNum, qr_image: qrImg };
  
  fetchAPI('savePaymentSettings', { settings: settings })
  .then(res => {
    btn.innerHTML = '<i class="fa-solid fa-check"></i> บันทึก'; btn.disabled = false;
    if(res.status === 'success') { showToast(res.msg, "success"); } else { showToast(res.msg, "error"); }
  }).catch(err => {
    btn.innerHTML = '<i class="fa-solid fa-check"></i> บันทึก'; btn.disabled = false;
    showToast("บันทึกไม่สำเร็จ: " + err.message, "error");
  });
}

async function uploadSystemQR(event) {
  const file = event.target.files[0]; if(!file) return;
  showToast("กำลังอัปโหลด QR Code...", "warning");
  
  const formData = new FormData();
  formData.append("action", "uploadAdminFile"); formData.append("password", adminPassword); formData.append("fileType", "image"); formData.append("extension", file.name.split('.').pop()); formData.append("file", file); 

  try {
    const response = await fetch(API_URL, { method: 'POST', body: formData });
    const res = await response.json();
    if(res.status === 'success') {
      document.getElementById('setting-qr-image').value = res.url; document.getElementById('setting-qr-preview').src = res.url;
      showToast("อัปโหลด QR Code สำเร็จ!", "success");
    } else { showToast(res.msg, "error"); }
  } catch (err) { showToast("อัปโหลดไม่สำเร็จ: " + err.message, "error"); }
}
