/**
 * ════════════════════════════════════════════════════════════
 *  LectureNotes AI — Frontend Script
 *  Handles: tabs, speech recognition, file upload, API calls,
 *           note rendering, copy/download/PDF, dark mode
 * ════════════════════════════════════════════════════════════
 */

// ── Backend base URL (same origin in production) ────────────────
const API_BASE = "http://127.0.0.1:5001";

// ── State ────────────────────────────────────────────────────────
let currentTab       = 'record';
let isRecording      = false;
let recognition      = null;
let timerInterval    = null;
let elapsedSeconds   = 0;
let uploadedFile     = null;
let lastNotes        = null;
let lastTranscript   = '';

// ════════════════════════════════════════════════════════════════
//  INIT
// ════════════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  checkAPIStatus();
  initSpeechRecognition();
});

/** Poll the backend status endpoint to update the badge. */
async function checkAPIStatus() {
  try {
    const res  = await fetch(`${API_BASE}/api/status`);
    const data = await res.json();
    const badge = document.getElementById('apiBadge');
    if (data.api_configured) {
      badge.textContent = '✓ AI Mode';
      badge.className   = 'api-badge badge-ai';
    } else {
      badge.textContent = 'Demo Mode';
      badge.className   = 'api-badge badge-demo';
    }
  } catch {
    // Backend not reachable
  }
}

// ════════════════════════════════════════════════════════════════
//  DARK / LIGHT MODE
// ════════════════════════════════════════════════════════════════
function toggleTheme() {
  const html  = document.documentElement;
  const isDark = html.getAttribute('data-theme') === 'dark';
  html.setAttribute('data-theme', isDark ? 'light' : 'dark');

  const icon = document.getElementById('themeIcon');
  // Moon icon for dark, Sun icon for light
  icon.innerHTML = isDark
    ? `<path d="M12 3v1m0 16v1M4.22 4.22l.71.71m12.73 12.73.71.71M3 12h1m16 0h1M4.22 19.78l.71-.71M18.95 5.05l-.71.71" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="2"/>`
    : `<path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// ════════════════════════════════════════════════════════════════
//  TABS
// ════════════════════════════════════════════════════════════════
function switchTab(tab) {
  currentTab = tab;
  ['record', 'upload', 'paste'].forEach(t => {
    document.getElementById(`tab${cap(t)}`).classList.toggle('active', t === tab);
    document.getElementById(`panel${cap(t)}`).classList.toggle('hidden', t !== tab);
  });
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// ════════════════════════════════════════════════════════════════
//  SPEECH RECOGNITION
// ════════════════════════════════════════════════════════════════
function initSpeechRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    document.getElementById('micStatus').textContent =
      'Speech recognition not supported in this browser. Try Chrome or Edge.';
    return;
  }
  recognition = new SR();
  recognition.continuous     = true;
  recognition.interimResults = true;
  recognition.lang           = 'en-US';

  let finalTranscript = '';

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const text = event.results[i][0].transcript;
      if (event.results[i].isFinal) { finalTranscript += text + ' '; }
      else { interim = text; }
    }
    document.getElementById('transcriptArea').value = finalTranscript + interim;
    updateRecordWordCount();
  };

  recognition.onerror = (e) => {
    if (e.error !== 'no-speech') {
      showToast('Microphone error: ' + e.error, 'error');
      stopRecording();
    }
  };

  recognition.onend = () => { if (isRecording) recognition.start(); };
}

function toggleRecording() {
  isRecording ? stopRecording() : startRecording();
}

function startRecording() {
  if (!recognition) { showToast('Speech recognition not available', 'error'); return; }
  isRecording = true;
  recognition.start();

  const btn   = document.getElementById('micBtn');
  btn.classList.add('recording');
  document.getElementById('micRings').classList.remove('hidden');
  document.getElementById('micStatus').textContent = 'Recording… speak clearly near your microphone';
  document.getElementById('recTimer').classList.remove('hidden');

  elapsedSeconds = 0;
  timerInterval  = setInterval(() => {
    elapsedSeconds++;
    document.getElementById('timerDisplay').textContent = formatTime(elapsedSeconds);
  }, 1000);
}

function stopRecording() {
  isRecording = false;
  if (recognition) recognition.stop();
  clearInterval(timerInterval);

  const btn = document.getElementById('micBtn');
  btn.classList.remove('recording');
  document.getElementById('micRings').classList.add('hidden');
  document.getElementById('recTimer').classList.add('hidden');
  document.getElementById('micStatus').textContent = 'Recording stopped. Click microphone to record again.';
}

function clearTranscript() {
  document.getElementById('transcriptArea').value = '';
  document.getElementById('recordCharCount').textContent = '0 words';
  if (recognition) recognition.abort();
  stopRecording();
  document.getElementById('micStatus').textContent = 'Click microphone to start recording';
}

function updateRecordWordCount() {
  const words = document.getElementById('transcriptArea').value.trim().split(/\s+/).filter(Boolean).length;
  document.getElementById('recordCharCount').textContent = `${words} word${words !== 1 ? 's' : ''}`;
}

function formatTime(s) {
  const m = Math.floor(s / 60).toString().padStart(2, '0');
  const sec = (s % 60).toString().padStart(2, '0');
  return `${m}:${sec}`;
}

// ════════════════════════════════════════════════════════════════
//  FILE UPLOAD
// ════════════════════════════════════════════════════════════════
function handleDragOver(e) {
  e.preventDefault();
  document.getElementById('dropZone').classList.add('drag-over');
}
function handleDragLeave() {
  document.getElementById('dropZone').classList.remove('drag-over');
}
function handleDrop(e) {
  e.preventDefault();
  document.getElementById('dropZone').classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) selectFile(file);
}
function handleFileSelect(e) {
  const file = e.target.files[0];
  if (file) selectFile(file);
}

function selectFile(file) {
  const allowed = ['audio/', 'video/'];
  if (!allowed.some(t => file.type.startsWith(t))) {
    showToast('Please select an audio or video file', 'error'); return;
  }
  if (file.size > 50 * 1024 * 1024) {
    showToast('File is too large (max 50 MB)', 'error'); return;
  }
  uploadedFile = file;

  document.getElementById('fileName').textContent = file.name;
  document.getElementById('fileSize').textContent = formatBytes(file.size);
  document.getElementById('filePreview').classList.remove('hidden');
  document.getElementById('dropZone').classList.add('hidden');
}

function removeFile() {
  uploadedFile = null;
  document.getElementById('filePreview').classList.add('hidden');
  document.getElementById('dropZone').classList.remove('hidden');
  document.getElementById('fileInput').value = '';
  document.getElementById('uploadProgress').classList.add('hidden');
}

function formatBytes(bytes) {
  if (bytes < 1024)       return bytes + ' B';
  if (bytes < 1024*1024)  return (bytes/1024).toFixed(1) + ' KB';
  return (bytes/(1024*1024)).toFixed(1) + ' MB';
}

// ════════════════════════════════════════════════════════════════
//  PASTE TAB
// ════════════════════════════════════════════════════════════════
function updatePasteCount() {
  const words = document.getElementById('pasteArea').value.trim().split(/\s+/).filter(Boolean).length;
  document.getElementById('pasteWordCount').textContent = `${words} word${words !== 1 ? 's' : ''}`;
}
function clearPaste() {
  document.getElementById('pasteArea').value = '';
  document.getElementById('pasteWordCount').textContent = '0 words';
}
function syncPasteToTranscript() { updatePasteCount(); }

// ════════════════════════════════════════════════════════════════
//  GENERATE NOTES — main flow
// ════════════════════════════════════════════════════════════════
async function generateNotes() {
  const transcript = getActiveTranscript();
  if (!transcript && currentTab !== 'upload') {
    showToast('Please record or paste some lecture content first', 'error'); return;
  }
  if (currentTab === 'upload' && !uploadedFile && !transcript) {
    showToast('Please upload an audio or video file first', 'error'); return;
  }

  showLoading();

  try {
    let notes;
    if (currentTab === 'upload' && uploadedFile) {
      const result = await uploadAndProcess(uploadedFile);
      lastTranscript = result.transcript;
      notes          = result.notes;
    } else {
      lastTranscript = transcript;
      notes = await fetchNotes(transcript);
    }
    lastNotes = notes;
    renderNotes(notes);
  } catch (err) {
    hideLoading();
    showToast('Error: ' + err.message, 'error');
  }
}

function getActiveTranscript() {
  if (currentTab === 'record') return document.getElementById('transcriptArea').value.trim();
  if (currentTab === 'paste')  return document.getElementById('pasteArea').value.trim();
  return '';
}

async function fetchNotes(transcript) {
  const res = await fetch(`${API_BASE}/api/generate-notes`, {
    method : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body   : JSON.stringify({ transcript }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Server error' }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

async function uploadAndProcess(file) {
  // Show upload progress
  const progressSection = document.getElementById('uploadProgress');
  const progressFill    = document.getElementById('progressFill');
  const progressLabel   = document.getElementById('progressLabel');
  progressSection.classList.remove('hidden');

  return new Promise((resolve, reject) => {
    const xhr  = new XMLHttpRequest();
    const form = new FormData();
    form.append('file', file);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        const pct = Math.round((e.loaded / e.total) * 100);
        progressFill.style.width  = pct + '%';
        progressLabel.textContent = `Uploading… ${pct}%`;
      }
    };

    xhr.onload = async () => {
      progressLabel.textContent = 'Transcribing…';
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText));
      } else {
        const err = JSON.parse(xhr.responseText || '{"error":"Upload failed"}');
        reject(new Error(err.error));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during upload'));
    xhr.open('POST', `${API_BASE}/api/process-file`);
    xhr.send(form);
  });
}

// ════════════════════════════════════════════════════════════════
//  LOADING ANIMATION
// ════════════════════════════════════════════════════════════════
let loadingStepTimer = null;

function showLoading() {
  document.getElementById('inputCard').classList.add('hidden');
  document.getElementById('loadingSection').classList.remove('hidden');
  document.getElementById('notesSection').classList.add('hidden');
  document.getElementById('generateBtn').disabled = true;

  // Animate steps
  const steps = ['ls1','ls2','ls3','ls4'];
  steps.forEach(id => document.getElementById(id).classList.remove('active'));
  let idx = 0;
  loadingStepTimer = setInterval(() => {
    if (idx > 0) document.getElementById(steps[idx-1]).classList.remove('active');
    if (idx < steps.length) {
      document.getElementById(steps[idx]).classList.add('active');
      idx++;
    }
  }, 900);
}

function hideLoading() {
  clearInterval(loadingStepTimer);
  document.getElementById('loadingSection').classList.add('hidden');
  document.getElementById('generateBtn').disabled = false;
}

// ════════════════════════════════════════════════════════════════
//  RENDER NOTES
// ════════════════════════════════════════════════════════════════
function renderNotes(notes) {
  hideLoading();

  // Title
  document.getElementById('notesTitle').textContent = notes.title || 'Lecture Notes';

  // Summary
  document.getElementById('summaryText').textContent = notes.summary || '—';

  // Key Points
  const kpList = document.getElementById('keyPointsList');
  kpList.innerHTML = '';
  (notes.key_points || []).forEach(pt => {
    const li = document.createElement('li');
    li.textContent = pt;
    kpList.appendChild(li);
  });

  // Important Concepts (tags)
  const tagsEl = document.getElementById('conceptsTags');
  tagsEl.innerHTML = '';
  (notes.important_concepts || []).forEach(c => {
    const span = document.createElement('span');
    span.className = 'tag';
    span.textContent = c;
    tagsEl.appendChild(span);
  });

  // Definitions
  const defsEl = document.getElementById('defsList');
  defsEl.innerHTML = '';
  const defs = notes.definitions || [];
  if (defs.length) {
    document.getElementById('defsCard').classList.remove('hidden');
    defs.forEach(d => {
      const div = document.createElement('div');
      div.className = 'def-item';
      div.innerHTML = `<div class="def-term">${escHtml(d.term)}</div>
                       <div class="def-body">${escHtml(d.definition)}</div>`;
      defsEl.appendChild(div);
    });
  } else {
    document.getElementById('defsCard').classList.add('hidden');
  }

  // Study Questions
  const qList = document.getElementById('questionsList');
  qList.innerHTML = '';
  (notes.study_questions || []).forEach(q => {
    const li = document.createElement('li');
    li.textContent = q;
    qList.appendChild(li);
  });

  // Action Items
  const aList = document.getElementById('actionsList');
  aList.innerHTML = '';
  (notes.action_items || []).forEach(a => {
    const li = document.createElement('li');
    li.textContent = a;
    aList.appendChild(li);
  });

  // Full transcript
  document.getElementById('fullTranscriptText').textContent = lastTranscript || '(transcript not available)';

  // Show section
  document.getElementById('notesSection').classList.remove('hidden');
  document.getElementById('notesSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function escHtml(str) {
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}

// ════════════════════════════════════════════════════════════════
//  TRANSCRIPT COLLAPSE
// ════════════════════════════════════════════════════════════════
function toggleTranscriptView() {
  const view     = document.getElementById('transcriptView');
  const chevron  = document.getElementById('transcriptChevron');
  const isHidden = view.classList.toggle('hidden');
  chevron.style.transform = isHidden ? 'rotate(0deg)' : 'rotate(180deg)';
}

// ════════════════════════════════════════════════════════════════
//  COPY / DOWNLOAD
// ════════════════════════════════════════════════════════════════
function buildNotesText(notes) {
  if (!notes) return '';
  let out = '';
  out += `=== ${notes.title || 'Lecture Notes'} ===\n\n`;
  out += `SUMMARY\n${'─'.repeat(40)}\n${notes.summary || ''}\n\n`;

  out += `KEY POINTS\n${'─'.repeat(40)}\n`;
  (notes.key_points||[]).forEach((p,i) => { out += `${i+1}. ${p}\n`; });

  out += `\nIMPORTANT CONCEPTS\n${'─'.repeat(40)}\n`;
  (notes.important_concepts||[]).forEach(c => { out += `• ${c}\n`; });

  out += `\nDEFINITIONS\n${'─'.repeat(40)}\n`;
  (notes.definitions||[]).forEach(d => { out += `${d.term}: ${d.definition}\n`; });

  out += `\nSTUDY QUESTIONS\n${'─'.repeat(40)}\n`;
  (notes.study_questions||[]).forEach((q,i) => { out += `${i+1}. ${q}\n`; });

  out += `\nACTION ITEMS\n${'─'.repeat(40)}\n`;
  (notes.action_items||[]).forEach(a => { out += `→ ${a}\n`; });

  if (lastTranscript) {
    out += `\nFULL TRANSCRIPT\n${'─'.repeat(40)}\n${lastTranscript}\n`;
  }
  return out;
}

function copyAllNotes() {
  const text = buildNotesText(lastNotes);
  navigator.clipboard.writeText(text)
    .then(() => showToast('✓ Notes copied to clipboard'))
    .catch(() => showToast('Could not copy — try downloading instead', 'error'));
}

function downloadTXT() {
  const text     = buildNotesText(lastNotes);
  const blob     = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url      = URL.createObjectURL(blob);
  const a        = document.createElement('a');
  const title    = (lastNotes?.title || 'lecture-notes').replace(/\s+/g, '_').toLowerCase();
  a.href         = url;
  a.download     = `${title}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('✓ Notes downloaded as TXT');
}

function downloadPDF() {
  // Use browser print to PDF — clean print stylesheet handles layout
  const title = lastNotes?.title || 'Lecture Notes';
  document.title = title;
  window.print();
  showToast('✓ Use "Save as PDF" in the print dialog');
}

// ════════════════════════════════════════════════════════════════
//  RESET
// ════════════════════════════════════════════════════════════════
function resetApp() {
  // Stop recording if active
  if (isRecording) stopRecording();

  // Clear inputs
  document.getElementById('transcriptArea').value = '';
  document.getElementById('pasteArea').value       = '';
  document.getElementById('recordCharCount').textContent = '0 words';
  document.getElementById('pasteWordCount').textContent  = '0 words';
  removeFile();

  // Reset state
  lastNotes      = null;
  lastTranscript = '';
  uploadedFile   = null;

  // Show input card, hide others
  document.getElementById('inputCard').classList.remove('hidden');
  document.getElementById('notesSection').classList.add('hidden');
  document.getElementById('loadingSection').classList.add('hidden');

  // Back to record tab
  switchTab('record');

  // Scroll to top
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ════════════════════════════════════════════════════════════════
//  TOAST NOTIFICATIONS
// ════════════════════════════════════════════════════════════════
let toastTimer = null;
function showToast(msg, type = 'success') {
  const el = document.getElementById('toast');
  document.getElementById('toastMsg').textContent = msg;
  el.style.background = type === 'error' ? '#dc2626' : '#1a1a1a';
  el.classList.remove('hidden');
  requestAnimationFrame(() => el.classList.add('show'));

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.classList.add('hidden'), 350);
  }, 3000);
}
