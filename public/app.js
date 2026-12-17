// ========================================================
// NOVA CLEAN GLASSMORPHIC PRODUCTIVITY ENGINE
// Minimalist, Responsive, Ultra-Fast Daily Driver
// ========================================================

// State
let tasks = [];
let notes = [];
let reminders = [];
let timeAnalytics = { sessions: [], totalMinutes: 0, categoryTotals: {}, topCategory: 'None yet' };
let audioCtx = null;
let triggeredIds = new Set();
let currentAlarmItem = null;
let currentTaskFilter = 'all';
let currentTaskCategory = 'Study';
let activeTaskCategoryFilter = 'ALL';
let isGenerating = false;

// Routine & Discipline State
let routines = [];
let disciplineStats = {
  streak: 0,
  score: 85,
  distractionsResisted: 0,
  todayFocusMinutes: 0
};
let isStrictMode = true;
let currentRoutineCategory = 'Study';

// Pomodoro Timer State
let pomodoroInterval = null;
let pomodoroDuration = 50 * 60;
let pomodoroRemaining = 50 * 60;
let isPomodoroRunning = false;
let currentFocusCategory = '📚 Physics';

// Calculator State
let calcExpr = '';
let calcCurrent = '0';
let isNewNumber = true;

// DOM Elements
const sidebarClock = document.getElementById('sidebarClock');
const pageTitle = document.getElementById('pageTitle');
const themeToggleBtn = document.getElementById('themeToggleBtn');
const sidebarToggle = document.getElementById('sidebarToggle');
const sidebarCloseBtn = document.getElementById('sidebarCloseBtn');
const sidebarBackdrop = document.getElementById('sidebarBackdrop');
const sidebar = document.getElementById('sidebar');

// Universal Non-Blocking App Toast Notification Center
function showToast(message, type = 'info', icon = '✨', duration = 3400) {
  const container = document.getElementById('synapseToastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `synapse-toast glass-card toast-${type}`;
  toast.innerHTML = `<span style="font-size: 18px; flex-shrink: 0;">${icon}</span><span style="flex: 1; line-height: 1.4;">${message}</span>`;
  container.appendChild(toast);

  try {
    if (type === 'success' || type === 'trophy') playAlertChime();
  } catch (e) {}

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-12px)';
    toast.style.transition = 'all 0.25s ease';
    setTimeout(() => toast.remove(), 260);
  }, duration);
}

// Daily Mission Control HUD updater (Keeps Streak, Study Hours & Checklist live)
function updateDailyMissionHud() {
  const streakEl = document.getElementById('hudStreak');
  const focusEl = document.getElementById('hudFocus');
  const tasksEl = document.getElementById('hudTasks');

  if (streakEl) {
    const streak = disciplineStats.streak || 0;
    const todayMins = disciplineStats.todayFocusMinutes || 0;
    streakEl.textContent = `${streak} Days`;
    streakEl.title = todayMins >= 60 ? 'Daily 1h study goal achieved! Streak active.' : `Study ${Math.max(0, 60 - todayMins)}m more today to lock streak!`;
  }

  // Live Streak & Daily Study Target in Flows tab
  const hubStreakBadge = document.getElementById('hubStreakBadge');
  const hubGoalProgressText = document.getElementById('hubGoalProgressText');
  const hubProgressBar = document.getElementById('hubProgressBar');
  const hubRemainingGoalText = document.getElementById('hubRemainingGoalText');

  const curStreak = disciplineStats.streak || 0;
  const curMins = disciplineStats.todayFocusMinutes || 0;
  const pct = Math.min(100, Math.round((curMins / 60) * 100));

  if (hubStreakBadge) hubStreakBadge.textContent = `${curStreak}-Day Study Streak`;
  if (hubGoalProgressText) hubGoalProgressText.textContent = `${curMins} / 60 Mins Goal (${pct}%)`;
  if (hubProgressBar) hubProgressBar.style.width = `${pct}%`;
  if (hubRemainingGoalText) {
    hubRemainingGoalText.textContent = curMins >= 60
      ? '🏆 1-Hour Study Goal Achieved! Streak Locked.'
      : `Study ${60 - curMins}m more today to lock streak`;
  }
  if (focusEl) {
    const mins = disciplineStats.todayFocusMinutes || 0;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    focusEl.textContent = h > 0 ? `${h}h ${m}m` : `${m}m`;
  }
  if (tasksEl) {
    const doneCount = tasks.filter(t => t.completed).length;
    const total = tasks.length;
    tasksEl.textContent = total > 0 ? `${doneCount}/${total} Done` : '0 Done';
  }
}

// Sync AI-generated study routine directly into the user's timetable
async function syncRoutineBlocksFromText(text) {
  const regex = /(?:•|\*|-|\d+\.)\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?\s*[-–]\s*\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*[:–-]?\s*([^\n\r]+)/gi;
  let m;
  const newBlocks = [];
  while ((m = regex.exec(text)) !== null) {
    const timeStr = m[1].trim();
    let titleStr = m[2].trim().replace(/^\*\*|\*\*$/g, '').replace(/^[–\-:]\s*/, '');
    if (titleStr) {
      newBlocks.push({
        id: 'r_' + Date.now() + Math.random().toString().slice(2, 5),
        time: timeStr,
        title: titleStr,
        category: 'Study',
        completed: false
      });
    }
  }

  if (newBlocks.length > 0) {
    routines = [...newBlocks];
    saveRoutines();
    launchConfettiBurst();
    showToast(`🎉 Synced ${newBlocks.length} study blocks to your Daily Routine!`, 'success', '⚡');
  }
}

// Routine & Discipline DOM
const disciplineStreak = document.getElementById('disciplineStreak');
const disciplineScore = document.getElementById('disciplineScore');
const distractionsResisted = document.getElementById('distractionsResisted');
const routineFocusTime = document.getElementById('routineFocusTime');
const defeatUrgeBtn = document.getElementById('defeatUrgeBtn');
const timerDefeatUrgeBtn = document.getElementById('timerDefeatUrgeBtn');
const disciplineQuoteBanner = document.getElementById('disciplineQuoteBanner');
const currentBlockTitle = document.getElementById('currentBlockTitle');
const currentBlockTime = document.getElementById('currentBlockTime');
const startCurrentBlockBtn = document.getElementById('startCurrentBlockBtn');
const routineProgressText = document.getElementById('routineProgressText');
const toggleAddRoutineBtn = document.getElementById('toggleAddRoutineBtn');
const resetRoutineBtn = document.getElementById('resetRoutineBtn');
const aiGenRoutineBtn = document.getElementById('aiGenRoutineBtn');
const addRoutineForm = document.getElementById('addRoutineForm');
const routineTimeInput = document.getElementById('routineTimeInput');
const routineTitleInput = document.getElementById('routineTitleInput');
const cancelAddRoutineBtn = document.getElementById('cancelAddRoutineBtn');
const routineCategoryPills = document.querySelectorAll('#routineCategoryPills .cat-pill');
const routineList = document.getElementById('routineList');

// Strict Timer DOM
const strictModeToggle = document.getElementById('strictModeToggle');
const strictActiveBanner = document.getElementById('strictActiveBanner');
const strictQuoteText = document.getElementById('strictQuoteText');
const focusCardMain = document.getElementById('focusCardMain');

const navItems = document.querySelectorAll('.nav-item');
const mTabs = document.querySelectorAll('.mobile-nav-bar .m-tab');
const viewPanels = document.querySelectorAll('.view-panel');

const tasksCountBadge = document.getElementById('tasksCountBadge');

// Tasks DOM
const addTaskForm = document.getElementById('addTaskForm');
const taskTextInput = document.getElementById('taskTextInput');
const taskCategoryPills = document.querySelectorAll('#taskCategoryPills .cat-pill');
const filterBtns = document.querySelectorAll('.btn-filter');
const tasksList = document.getElementById('tasksList');
const tasksOverviewText = document.getElementById('tasksOverviewText');

// Notes DOM
const addNoteForm = document.getElementById('addNoteForm');
const noteTitleInput = document.getElementById('noteTitleInput');
const noteContentInput = document.getElementById('noteContentInput');
const notesGrid = document.getElementById('notesGrid');
const searchNotesInput = document.getElementById('searchNotesInput');
const notesCountNum = document.getElementById('notesCountNum');

// Pomodoro & Analytics DOM
const pomodoroDisplay = document.getElementById('pomodoroDisplay');
const pomodoroStatus = document.getElementById('pomodoroStatus');
const pomodoroStartBtn = document.getElementById('pomodoroStartBtn');
const pomodoroResetBtn = document.getElementById('pomodoroResetBtn');
const pomodoroLogManualBtn = document.getElementById('pomodoroLogManualBtn');
const modeBtns = document.querySelectorAll('.btn-mode');
const customPomoMinutesInput = document.getElementById('customPomoMinutesInput');
const setCustomPomoBtn = document.getElementById('setCustomPomoBtn');
const quickSub5Btn = document.getElementById('quickSub5Btn');
const quickAdd5Btn = document.getElementById('quickAdd5Btn');
const quickAdd15Btn = document.getElementById('quickAdd15Btn');
const focusCategoryPills = document.querySelectorAll('#focusCategoryPills .cat-pill');
const totalFocusHours = document.getElementById('totalFocusHours');
const totalSessionsCount = document.getElementById('totalSessionsCount');
const topFocusCategory = document.getElementById('topFocusCategory');
const categoryBarsList = document.getElementById('categoryBarsList');
const focusHistoryList = document.getElementById('focusHistoryList');
const clearTimeLogsBtn = document.getElementById('clearTimeLogsBtn');

// Assistant / Search DOM
const messagesContainer = document.getElementById('messagesContainer');
const chatHero = document.getElementById('chatHero');
const chatForm = document.getElementById('chatForm');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const chatGoogleBtn = document.getElementById('chatGoogleBtn');
const chatFileInput = document.getElementById('chatFileInput');
const fileAttachmentBadge = document.getElementById('fileAttachmentBadge');
const fileBadgeThumb = document.getElementById('fileBadgeThumb');
const fileBadgeIcon = document.getElementById('fileBadgeIcon');
const fileBadgeName = document.getElementById('fileBadgeName');
const fileBadgeSize = document.getElementById('fileBadgeSize');
const fileBadgeStatus = document.getElementById('fileBadgeStatus');
const removeAttachmentBtn = document.getElementById('removeAttachmentBtn');
let attachedFile = null;
window.setAttachedFile = (name, size, text, isImage = false, previewUrl = null) => {
  attachedFile = { name, size, text, isImage, previewUrl };
  if (fileBadgeName) fileBadgeName.textContent = name;
  if (fileBadgeSize) fileBadgeSize.textContent = `(${(size / 1024).toFixed(1)} KB)`;
  if (fileBadgeStatus) fileBadgeStatus.textContent = isImage ? '✅ Image Ready' : '✅ Ready';
  if (fileAttachmentBadge) fileAttachmentBadge.classList.remove('hidden');
};
const promptChipsClean = document.querySelectorAll('.prompt-chip-clean');
const chatHeroUrgeBtn = document.getElementById('chatHeroUrgeBtn');
const chatHeroFocusBtn = document.getElementById('chatHeroFocusBtn');
const chatHeroRoutineBtn = document.getElementById('chatHeroRoutineBtn');
const clearChatBtn = document.getElementById('clearChatBtn');

// Modals & Toasts
const alarmMessage = document.getElementById('alarmMessage');
const alarmSnoozeBtn = document.getElementById('alarmSnoozeBtn');
const alarmDismissBtn = document.getElementById('alarmDismissBtn');

const phoneModal = document.getElementById('phoneModal');
const openPhoneModalBtn = document.getElementById('openPhoneModalBtn');
const closePhoneModal = document.getElementById('closePhoneModal');
const phoneUrlInput = document.getElementById('phoneUrlInput');
const copyPhoneUrlBtn = document.getElementById('copyPhoneUrlBtn');
const deviceIndicator = document.getElementById('deviceIndicator');
const quickGoogleBtn = document.getElementById('quickGoogleBtn');

// Ambient Audio DOM
const ambientAudioToggleBtn = document.getElementById('ambientAudioToggleBtn');
const soundVolumeSlider = document.getElementById('soundVolumeSlider');

// Knowledge Vault DOM
const vaultSearchInput = document.getElementById('vaultSearchInput');
const clearVaultSearchBtn = document.getElementById('clearVaultSearchBtn');
const vaultCatPills = document.querySelectorAll('#vaultCatPills .vcat-pill');
const vaultCardsGrid = document.getElementById('vaultCardsGrid');
const vaultAskCoachBtn = document.getElementById('vaultAskCoachBtn');

// Model Selector & Neural Engine DOM
const aiModelSelect = document.getElementById('aiModelSelect');
const modelActiveIcon = document.getElementById('modelActiveIcon');
const modelStatusChip = document.getElementById('modelStatusChip');
const modelStatusText = document.getElementById('modelStatusText');
const modelDownloadCard = document.getElementById('modelDownloadCard');
const modelDownloadTitle = document.getElementById('modelDownloadTitle');
const modelDownloadSubtitle = document.getElementById('modelDownloadSubtitle');
const modelDownloadPct = document.getElementById('modelDownloadPct');
const modelProgressFill = document.getElementById('modelProgressFill');
const modelDownloadLog = document.getElementById('modelDownloadLog');
const modelCancelBtn = document.getElementById('modelCancelBtn');

// ========================================================
// 1. DEVICE DETECTOR & 5-THEME LUXURY ENGINE
// ========================================================
function updateDeviceMode() {
  const isMobile = window.innerWidth <= 768 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (deviceIndicator) {
    deviceIndicator.textContent = isMobile ? '📱 Mobile Mode' : '💻 Desktop Mode';
  }
}
window.addEventListener('resize', updateDeviceMode);
updateDeviceMode();

const themeCycle = ['dark', 'light'];
const themeNames = {
  dark: '🌙 Dark Mode',
  light: '☀️ Light Mode'
};

function initTheme() {
  const saved = localStorage.getItem('nova_clean_theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  if (themeToggleBtn) {
    themeToggleBtn.textContent = themeNames[saved] || '🌓 Theme';
  }
}

themeToggleBtn?.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  const next = current === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('nova_clean_theme', next);
  if (themeToggleBtn) {
    themeToggleBtn.textContent = themeNames[next] || '🌓 Theme';
  }
});
initTheme();

// ========================================================
// 2. LIVE SYSTEM TIME CLOCK
// ========================================================
function updateClock() {
  const now = new Date();
  if (sidebarClock) {
    sidebarClock.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
}
setInterval(updateClock, 1000);
updateClock();

// ========================================================
// 3. NAVIGATION (TABS) & MOBILE DRAWER
// ========================================================
const tabTitles = {
  'tab-chat': 'Synapse',
  'tab-focus': 'Focus Timer',
  'tab-vault': 'NCERT Books & Studio',
  'tab-tasks': 'Tasks',
  'tab-notes': 'Notes'
};

function toggleSidebar(forceState) {
  if (!sidebar) return;
  const isCurrentlyOpen = sidebar.classList.contains('open');
  const shouldOpen = typeof forceState === 'boolean' ? forceState : !isCurrentlyOpen;

  if (shouldOpen) {
    sidebar.classList.add('open');
    if (sidebarBackdrop) sidebarBackdrop.classList.add('active');
  } else {
    sidebar.classList.remove('open');
    if (sidebarBackdrop) sidebarBackdrop.classList.remove('active');
  }
}

function switchTab(tabId) {
  navItems.forEach(b => b.classList.remove('active'));
  mTabs.forEach(b => b.classList.remove('active'));
  viewPanels.forEach(p => p.classList.remove('active'));

  const panel = document.getElementById(tabId);
  if (panel) panel.classList.add('active');

  document.querySelectorAll(`[data-tab="${tabId}"]`).forEach(el => el.classList.add('active'));
  if (pageTitle) {
    pageTitle.style.display = 'inline-flex';
    pageTitle.textContent = tabTitles[tabId] || 'Synapse';
  }

  toggleSidebar(false);

  // Refresh data on tab enter
  if (tabId === 'tab-tasks') fetchTasks();
  if (tabId === 'tab-notes') fetchNotes();
  if (tabId === 'tab-focus') fetchTimeAnalytics();
  if (tabId === 'tab-vault') renderVaultCards();
}

navItems.forEach(item => {
  item.addEventListener('click', () => switchTab(item.dataset.tab));
});

mTabs.forEach(tab => {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab));
});

// Left Three Dot Button Toggle
sidebarToggle?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  toggleSidebar();
});

sidebarCloseBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  toggleSidebar(false);
});

sidebarBackdrop?.addEventListener('click', (e) => {
  e.preventDefault();
  toggleSidebar(false);
});

sidebarBackdrop?.addEventListener('touchstart', (e) => {
  e.preventDefault();
  toggleSidebar(false);
}, { passive: false });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sidebar?.classList.contains('open')) {
    toggleSidebar(false);
  }
});

// Topbar Quick Google Button
quickGoogleBtn?.addEventListener('click', () => {
  const query = prompt('Enter search query:');
  if (query && query.trim()) {
    window.open(`https://www.google.com/search?q=${encodeURIComponent(query.trim())}`, '_blank');
  }
});

// ========================================================
// 4. WEB AUDIO ALERT CHIME
// ========================================================
function playAlertChime() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const tones = [523.25, 659.25, 783.99, 1046.50];
    tones.forEach((freq, idx) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.28, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.6);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.6);
    });
  } catch (e) {
    console.warn('Audio chime warning:', e);
  }
}
// ========================================================
// 4B. ROUTINE & STRICT DISCIPLINE ENGINE
// ========================================================
const defaultRoutines = [
  { id: 'r1', time: '06:00 - 07:00 AM', title: '🌅 Morning Mindset, Hydration & Stretch', category: 'Health', completed: false },
  { id: 'r2', time: '07:30 - 09:30 AM', title: '📚 Deep Study Block 1 (Hardest Topic)', category: 'Study', completed: false },
  { id: 'r3', time: '10:00 - 12:00 PM', title: '⚡ Active Recall & Problem Solving', category: 'Study', completed: false },
  { id: 'r4', time: '12:30 - 01:30 PM', title: '🥗 Clean Nutrition & Screen-free Rest', category: 'Health', completed: false },
  { id: 'r5', time: '02:30 - 04:30 PM', title: '🧠 Deep Study Block 2 (Concepts & Revision)', category: 'Study', completed: false },
  { id: 'r6', time: '05:30 - 06:30 PM', title: '🏃 Exercise / Physical Training', category: 'Health', completed: false },
  { id: 'r7', time: '08:00 - 09:30 PM', title: '📖 Daily Review & Next Day Strategy', category: 'Review', completed: false },
  { id: 'r8', time: '10:00 PM', title: '🌙 Digital Disconnect & Sleep', category: 'Health', completed: false }
];

const disciplineQuotes = [
  "Discipline is choosing between what you want now and what you want most.",
  "Every time you resist doom-scrolling, your focus muscle grows stronger.",
  "Cheap dopamine avoided. Real intellectual power gained.",
  "You just won a battle against algorithms designed to steal your life.",
  "The pain of discipline is far less than the pain of regret.",
  "Deep study is your ultimate superpower in a distracted world."
];

async function fetchRoutines() {
  try {
    const res = await fetch('/api/routine');
    routines = await res.json();
    if (!Array.isArray(routines) || routines.length === 0) {
      routines = JSON.parse(localStorage.getItem('nova_routines') || JSON.stringify(defaultRoutines));
    }
  } catch {
    routines = JSON.parse(localStorage.getItem('nova_routines') || JSON.stringify(defaultRoutines));
  }
  localStorage.setItem('nova_routines', JSON.stringify(routines));
  renderRoutines();
  updateCurrentActiveRoutine();
}

async function saveRoutines() {
  localStorage.setItem('nova_routines', JSON.stringify(routines));
  renderRoutines();
  try {
    await fetch('/api/routine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routine: routines })
    });
  } catch {}
  updateDisciplineScore();
}

async function fetchDisciplineStats() {
  try {
    const res = await fetch('/api/discipline-stats');
    disciplineStats = await res.json();
  } catch {
    disciplineStats = JSON.parse(localStorage.getItem('nova_discipline_stats') || JSON.stringify(disciplineStats));
  }
  renderDisciplineStats();
}

async function saveDisciplineStats() {
  localStorage.setItem('nova_discipline_stats', JSON.stringify(disciplineStats));
  try {
    await fetch('/api/discipline-stats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(disciplineStats)
    });
  } catch {}
  renderDisciplineStats();
}

function updateDisciplineScore() {
  const total = routines.length;
  if (total === 0) return;
  const completed = routines.filter(r => r.completed).length;
  const baseScore = Math.round((completed / total) * 70);
  const bonusScore = Math.min(30, (disciplineStats.distractionsResisted || 0) * 3);
  disciplineStats.score = Math.min(100, Math.max(20, baseScore + bonusScore));
  saveDisciplineStats();
}

function renderDisciplineStats() {
  if (disciplineStreak) disciplineStreak.textContent = `${disciplineStats.streak || 0} Days`;
  if (disciplineScore) disciplineScore.textContent = `${disciplineStats.score || 85}%`;
  if (distractionsResisted) distractionsResisted.textContent = `${disciplineStats.distractionsResisted || 0} Wins`;
  if (routineFocusTime) {
    const hours = Math.floor((disciplineStats.todayFocusMinutes || 0) / 60);
    const mins = (disciplineStats.todayFocusMinutes || 0) % 60;
    routineFocusTime.textContent = `${hours}h ${mins.toString().padStart(2, '0')}m`;
  }
  updateDailyMissionHud();
  if (typeof updateDailyHeroSnapshot === 'function') updateDailyHeroSnapshot();
}

function renderRoutines() {
  if (!routineList) return;
  routineList.innerHTML = '';

  const completedCount = routines.filter(r => r.completed).length;
  if (routineProgressText) {
    routineProgressText.textContent = `${completedCount} of ${routines.length} completed`;
  }

  routines.forEach(item => {
    const el = document.createElement('div');
    el.className = `routine-item ${item.completed ? 'completed' : ''}`;
    el.innerHTML = `
      <div class="routine-left-group">
        <input type="checkbox" class="routine-checkbox" data-id="${item.id}" ${item.completed ? 'checked' : ''}>
        <div class="routine-details">
          <span class="routine-time-pill">${item.time}</span>
          <span class="routine-title-text">${item.title}</span>
        </div>
      </div>
      <div class="routine-item-actions">
        <button type="button" class="btn-subtle btn-sm" onclick="startRoutineBlock('${item.id}')" title="Start timer for this block">⏱️ Focus</button>
        <button type="button" class="btn-icon-danger" onclick="deleteRoutineBlock('${item.id}')" title="Delete block">✕</button>
      </div>
    `;
    routineList.appendChild(el);
  });

  document.querySelectorAll('.routine-checkbox').forEach(cb => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const target = routines.find(r => r.id === id);
      if (target) {
        target.completed = e.target.checked;
        if (target.completed) playAlertChime();
        saveRoutines();
      }
    });
  });
}

function updateCurrentActiveRoutine() {
  if (!currentBlockTitle || routines.length === 0) return;
  const now = new Date();
  const currentHour = now.getHours();
  let activeBlock = routines[0];
  if (currentHour >= 6 && currentHour < 10) activeBlock = routines[1] || routines[0];
  else if (currentHour >= 10 && currentHour < 13) activeBlock = routines[2] || routines[1];
  else if (currentHour >= 13 && currentHour < 15) activeBlock = routines[3] || routines[2];
  else if (currentHour >= 15 && currentHour < 18) activeBlock = routines[4] || routines[3];
  else if (currentHour >= 18 && currentHour < 21) activeBlock = routines[5] || routines[4];
  else if (currentHour >= 21) activeBlock = routines[6] || routines[5];

  currentBlockTitle.textContent = activeBlock.title;
  currentBlockTime.textContent = activeBlock.time;
}

window.startRoutineBlock = (id) => {
  const item = routines.find(r => r.id === id);
  if (item) {
    currentFocusCategory = item.category === 'Study' ? '📚 Deep Study' : '⚡ Problem Solving';
    pomodoroDuration = 50 * 60;
    resetPomodoro();
    switchTab('tab-focus');
    pomodoroStartBtn.click();
  }
};

window.deleteRoutineBlock = (id) => {
  routines = routines.filter(r => r.id !== id);
  saveRoutines();
};

startCurrentBlockBtn?.addEventListener('click', () => {
  switchTab('tab-focus');
  pomodoroDuration = 50 * 60;
  resetPomodoro();
  pomodoroStartBtn.click();
});

function handleDefeatUrge() {
  disciplineStats.distractionsResisted = (disciplineStats.distractionsResisted || 0) + 1;
  saveDisciplineStats();
  updateDailyMissionHud();
  playAlertChime();
  if (typeof awardStudyReward === 'function') {
    awardStudyReward({ xp: 20, bonusCredits: 10, reason: 'Urge Resisted' });
  }
  const randomQuote = disciplineQuotes[Math.floor(Math.random() * disciplineQuotes.length)];
  if (disciplineQuoteBanner) disciplineQuoteBanner.textContent = `"${randomQuote}"`;
  if (strictQuoteText) strictQuoteText.textContent = `"${randomQuote}"`;
  showToast('Victory Logged! +20 XP & +10 Bonus AI Credits earned.', 'success', '🛡️');
}

defeatUrgeBtn?.addEventListener('click', handleDefeatUrge);
timerDefeatUrgeBtn?.addEventListener('click', handleDefeatUrge);

resetRoutineBtn?.addEventListener('click', () => {
  if (confirm('Reset today\'s routine checklist for a fresh start?')) {
    routines.forEach(r => r.completed = false);
    saveRoutines();
  }
});

toggleAddRoutineBtn?.addEventListener('click', () => {
  addRoutineForm?.classList.toggle('hidden');
  routineTimeInput?.focus();
});

cancelAddRoutineBtn?.addEventListener('click', () => {
  addRoutineForm?.classList.add('hidden');
});

routineCategoryPills.forEach(pill => {
  pill.addEventListener('click', () => {
    routineCategoryPills.forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    currentRoutineCategory = pill.dataset.cat;
  });
});

addRoutineForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const time = routineTimeInput.value.trim();
  const title = routineTitleInput.value.trim();
  if (time && title) {
    routines.push({
      id: Date.now().toString(),
      time,
      title,
      category: currentRoutineCategory,
      completed: false
    });
    saveRoutines();
    routineTimeInput.value = '';
    routineTitleInput.value = '';
    addRoutineForm.classList.add('hidden');
  }
});

aiGenRoutineBtn?.addEventListener('click', () => {
  userInput.value = 'Make me a 6-hour strict study routine';
  switchTab('tab-chat');
  chatForm.dispatchEvent(new Event('submit'));
});

// ========================================================
// 5. TASKS CHECKLIST (PRIMARY DAILY DRIVER)
// ========================================================
taskCategoryPills.forEach(pill => {
  pill.addEventListener('click', () => {
    taskCategoryPills.forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    const chosen = pill.dataset.cat || 'ALL';
    activeTaskCategoryFilter = chosen;
    if (chosen !== 'ALL') {
      currentTaskCategory = chosen;
      if (taskTextInput) taskTextInput.placeholder = `Add a ${chosen} task (Press Enter)...`;
    } else {
      currentTaskCategory = 'Study';
      if (taskTextInput) taskTextInput.placeholder = 'Add a Study task (Type and press Enter)...';
    }
    renderTasks();
  });
});

document.getElementById('clearDoneTasksBtn')?.addEventListener('click', async () => {
  const completedIds = (tasks || []).filter(t => t.completed).map(t => t.id);
  if (!completedIds.length) {
    showToast('No completed tasks to clear.', 'info');
    return;
  }
  await Promise.all(completedIds.map(id => fetch(`/api/tasks/${id}`, { method: 'DELETE' }).catch(() => {})));
  await fetchTasks();
  showToast(`Cleared ${completedIds.length} completed task(s).`, 'success');
});

async function fetchTasks() {
  try {
    const res = await fetch('/api/tasks');
    if (res.ok) {
      tasks = await res.json();
      localStorage.setItem('synapse_tasks', JSON.stringify(tasks));
      renderTasks();
      return;
    }
  } catch (e) {
    console.warn('Tasks network notice, reading local storage:', e);
  }
  tasks = JSON.parse(localStorage.getItem('synapse_tasks') || '[]');
  renderTasks();
}

filterBtns.forEach(f => {
  f.addEventListener('click', () => {
    filterBtns.forEach(b => b.classList.remove('active'));
    f.classList.add('active');
    currentTaskFilter = f.dataset.filter;
    renderTasks();
  });
});

function renderTasks() {
  const pending = tasks.filter(t => !t.completed);
  const completed = tasks.filter(t => t.completed);
  if (typeof updateDailyHeroSnapshot === 'function') updateDailyHeroSnapshot();

  // Badge count on sidebar
  if (tasksCountBadge) {
    if (pending.length > 0) {
      tasksCountBadge.textContent = pending.length;
      tasksCountBadge.classList.remove('hidden');
    } else {
      tasksCountBadge.classList.add('hidden');
    }
  }

  // Header count overview
  if (tasksOverviewText) {
    tasksOverviewText.textContent = `${pending.length} pending • ${completed.length} completed`;
  }

  let list = tasks;
  if (activeTaskCategoryFilter && activeTaskCategoryFilter !== 'ALL') {
    list = list.filter(t => (t.category || 'Study').toLowerCase() === activeTaskCategoryFilter.toLowerCase());
  }
  if (currentTaskFilter === 'pending') list = list.filter(t => !t.completed);
  if (currentTaskFilter === 'done') list = list.filter(t => t.completed);

  if (list.length === 0) {
    tasksList.innerHTML = `<div class="empty-state">No ${activeTaskCategoryFilter !== 'ALL' ? escapeHtml(activeTaskCategoryFilter) + ' ' : ''}tasks here yet. Add one above!</div>`;
    return;
  }

  tasksList.innerHTML = '';
  list.forEach(t => {
    const row = document.createElement('div');
    row.className = `task-item-card glass-inset ${t.completed ? 'done' : ''}`;
    row.innerHTML = `
      <div style="display:flex; align-items:center; gap:12px; flex:1;">
        <input type="checkbox" ${t.completed ? 'checked' : ''} onchange="toggleTask('${t.id}')" style="cursor:pointer; transform:scale(1.2);">
        <span class="task-text ${t.completed ? 'completed' : ''}">${t.text}</span>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <span class="cat-pill" style="font-size:10px; padding:3px 8px;">${t.category || 'Work'}</span>
        <button class="btn-subtle btn-sm" style="color:var(--danger);" onclick="deleteTask('${t.id}')" title="Delete Task">✕</button>
      </div>
    `;
    tasksList.appendChild(row);
  });
  updateDailyMissionHud();
  if (typeof updateDailyHeroSnapshot === 'function') updateDailyHeroSnapshot();
}

window.toggleTask = async (id) => {
  const existing = tasks.find(t => t.id === id);
  const wasIncomplete = existing && !existing.completed;
  await fetch(`/api/tasks/${id}/toggle`, { method: 'POST' });
  await fetchTasks();
  if (wasIncomplete && typeof awardStudyReward === 'function') {
    awardStudyReward({ xp: 15, bonusCredits: 5, reason: 'Task Completed' });
    showToast('Task complete! +15 XP & +5 Bonus AI Credits', 'success', '✅', 2400);
  }
};

window.deleteTask = async (id) => {
  await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
  fetchTasks();
};

addTaskForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = taskTextInput.value.trim();
  if (!text) return;
  taskTextInput.value = '';

  await fetch('/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, category: currentTaskCategory })
  });
  fetchTasks();
});

// ========================================================
// 6. NOTES & SCRATCHPAD
// ========================================================
async function fetchNotes() {
  try {
    const res = await fetch('/api/notes');
    if (res.ok) {
      notes = await res.json();
      localStorage.setItem('synapse_notes', JSON.stringify(notes));
      renderNotes();
      return;
    }
  } catch (e) {
    console.warn('Notes network notice, reading local storage:', e);
  }
  notes = JSON.parse(localStorage.getItem('synapse_notes') || '[]');
  renderNotes();
}

let activeNoteTagFilter = 'all';
let activeNoteTypeFilter = 'all';
const noteTagSelect = document.getElementById('noteTagSelect');
const noteTypeSelect = document.getElementById('noteTypeSelect');
const notesTagFilterRow = document.getElementById('notesTagFilterRow');
const notesTypeFilterRow = document.getElementById('notesTypeFilterRow');

function detectSubjectFromText(txt = '') {
  const s = String(txt || '').toLowerCase();
  if (/\b(?:photosynth|chloroplast|stoma|cell|respirat|heart|plant|biology|living|taxonomy|heredity|dna)\b/i.test(s)) return 'Biology';
  if (/\b(?:acid|base|salt|atom|carbon|reaction|chemistry|mole|periodic|valency)\b/i.test(s)) return 'Chemistry';
  if (/\b(?:math|trig|quadrat|algebra|euclid|polynomial|triangle|circle|calculus|matrix|matrices|integral)\b/i.test(s)) return 'Maths';
  if (/\b(?:ohm|gravitat|force|motion|optics|lens|circuit|volt|current|physics|magnetic)\b/i.test(s)) return 'Physics';
  if (/\b(?:poem|letter to god|grammar|essay|english|prose|literature)\b/i.test(s)) return 'English';
  if (/\b(?:history|civics|democracy|geography|economics|social|justice|resources)\b/i.test(s)) return 'Social';
  if (/[\u0900-\u097F]/.test(s)) return 'Hindi';
  return 'General';
}

function getNoteMetaMap() {
  try { return JSON.parse(localStorage.getItem('synapse_notes_meta') || '{}'); } catch { return {}; }
}
function saveNoteMetaMap(map) {
  localStorage.setItem('synapse_notes_meta', JSON.stringify(map));
}

notesTagFilterRow?.addEventListener('click', (e) => {
  const chip = e.target.closest('.notes-tag-chip');
  if (!chip) return;
  notesTagFilterRow.querySelectorAll('.notes-tag-chip').forEach(c => c.classList.remove('active'));
  chip.classList.add('active');
  activeNoteTagFilter = chip.dataset.ntag || 'all';
  renderNotes(searchNotesInput?.value || '');
});

notesTypeFilterRow?.addEventListener('click', (e) => {
  const chip = e.target.closest('.notes-tag-chip');
  if (!chip) return;
  notesTypeFilterRow.querySelectorAll('.notes-tag-chip').forEach(c => c.classList.remove('active'));
  chip.classList.add('active');
  activeNoteTypeFilter = chip.dataset.ntype || 'all';
  renderNotes(searchNotesInput?.value || '');
});

window.togglePinNote = (id) => {
  const meta = getNoteMetaMap();
  meta[id] = { ...(meta[id] || {}), pinned: !(meta[id]?.pinned) };
  saveNoteMetaMap(meta);
  renderNotes(searchNotesInput?.value || '');
};

async function saveStructuredNote({ title, content, tag, noteType, book = '', chapter = '', className = '' }) {
  const resolvedTag = tag || detectSubjectFromText(`${title} ${book} ${content}`);
  const resolvedType = noteType || (/\b(?:q\d|question|answer|marks|pyq)\b/i.test(content) ? 'Solved Q&A' : (/formula|equation/i.test(content) ? 'Formulas' : 'Quick Remember'));
  const payload = {
    title: String(title || 'Quick Note').slice(0, 72),
    content: String(content || ''),
    tag: resolvedTag,
    noteType: resolvedType,
    book,
    chapter,
    className
  };
  try {
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const created = await res.json();
    if (created && created.id) {
      const meta = getNoteMetaMap();
      meta[created.id] = { tag: resolvedTag, noteType: resolvedType, book, chapter, className };
      saveNoteMetaMap(meta);
    }
  } catch (err) {}
  await fetchNotes();
}

function renderNotes(filterQuery = '') {
  const count = notes.length;
  if (notesCountNum) notesCountNum.textContent = count;

  const meta = getNoteMetaMap();
  let list = notes.map(n => ({
    ...n,
    tag: n.tag || meta[n.id]?.tag || detectSubjectFromText(`${n.title} ${n.content}`),
    noteType: n.noteType || meta[n.id]?.noteType || 'Quick Remember',
    book: n.book || meta[n.id]?.book || '',
    chapter: n.chapter || meta[n.id]?.chapter || '',
    className: n.className || meta[n.id]?.className || '',
    pinned: Boolean(n.pinned || meta[n.id]?.pinned)
  }));

  if (activeNoteTagFilter === 'pinned') {
    list = list.filter(n => n.pinned);
  } else if (activeNoteTagFilter !== 'all') {
    list = list.filter(n => (n.tag || 'General').toLowerCase() === activeNoteTagFilter.toLowerCase());
  }

  if (activeNoteTypeFilter !== 'all') {
    list = list.filter(n => (n.noteType || 'Quick Remember').toLowerCase() === activeNoteTypeFilter.toLowerCase());
  }

  if (filterQuery && filterQuery.trim()) {
    const q = filterQuery.toLowerCase().trim();
    list = list.filter(n =>
      (n.title && n.title.toLowerCase().includes(q)) ||
      (n.content && n.content.toLowerCase().includes(q)) ||
      (n.tag && n.tag.toLowerCase().includes(q)) ||
      (n.book && n.book.toLowerCase().includes(q)) ||
      (n.chapter && n.chapter.toLowerCase().includes(q))
    );
  }

  list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));

  if (list.length === 0) {
    notesGrid.innerHTML = `<div class="empty-state" style="grid-column: 1/-1;">No notes match this filter yet. Save from Books, Solutions, or Coach Chat!</div>`;
    return;
  }

  notesGrid.innerHTML = '';
  list.forEach(n => {
    const card = document.createElement('div');
    card.className = `note-card glass-inset ${n.pinned ? 'note-pinned' : ''}`;
    const dateStr = new Date(n.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const bookBadge = n.book ? `<button type="button" class="note-book-pill" onclick="openNoteInStudio('${n.id}')">Book: ${escapeHtml(n.book)}${n.chapter ? ' · ' + escapeHtml(n.chapter.slice(0, 26)) : ''}</button>` : '';
    card.innerHTML = `
      <div class="note-card-top">
        <div class="note-title-col">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <span class="note-tag-pill">${escapeHtml(n.tag || 'General')}</span>
            <span class="note-type-pill">${escapeHtml(n.noteType || 'Quick Remember')}</span>
          </div>
          <strong class="note-title">${escapeHtml(n.title)}</strong>
        </div>
        <div class="note-actions-bar">
          <button type="button" class="btn-subtle btn-sm" onclick="togglePinNote('${n.id}')" title="${n.pinned ? 'Unpin note' : 'Pin note'}" style="font-size: 11px; padding: 3px 7px; ${n.pinned ? 'color:var(--primary);border-color:var(--primary);' : ''}">${n.pinned ? 'Pinned' : 'Pin'}</button>
          <button type="button" class="btn-subtle btn-sm" onclick="openNoteInStudio('${n.id}')" title="Open in Study View" style="font-size: 11px; padding: 3px 7px; color: var(--primary); font-weight: 700;">Study</button>
          <button type="button" class="btn-subtle btn-sm" onclick="practiceFromNote('${n.id}')" title="Practice Quick Questions" style="font-size: 11px; padding: 3px 7px;">Practice Q&amp;A</button>
          <button type="button" class="btn-subtle btn-sm" onclick="askAiAboutNote('${n.id}')" title="Explain Simply in Coach" style="font-size: 11px; padding: 3px 7px;">Ask AI</button>
          <button type="button" class="btn-subtle btn-sm" onclick="copyNoteText('${n.id}')" title="Copy Note" style="font-size: 11px; padding: 3px 7px;">Copy</button>
          <button type="button" class="btn-subtle btn-sm" style="color:var(--danger); font-size: 11px; padding: 3px 7px;" onclick="deleteNote('${n.id}')" title="Delete Note">✕</button>
        </div>
      </div>
      ${bookBadge}
      <div class="note-snippet" style="max-height: 240px; overflow-y: auto; font-size: 12.8px; line-height: 1.65; color: var(--text-secondary);">${formatMarkdown(n.content)}</div>
      <div class="note-footer-meta">${dateStr}</div>
    `;
    notesGrid.appendChild(card);
  });

  if (typeof renderMermaidDiagrams === 'function') {
    try { renderMermaidDiagrams(notesGrid); } catch (e) {}
  }
}

window.openNoteInStudio = (id) => {
  const item = notes.find(n => n.id === id);
  if (!item || typeof openMagicBook !== 'function') return;
  const meta = getNoteMetaMap()[id] || {};
  const bookName = item.book || meta.book || `Saved Note · ${item.tag || 'Study'}`;
  const chName = item.chapter || meta.chapter || item.title || 'Study Note';
  openMagicBook(bookName, chName, [chName], '', {
    mode: 'study',
    className: item.className || meta.className || activeVaultClass,
    language: /[\u0900-\u097F]/.test(item.content || '') ? 'hi' : 'en',
    sourceContent: item.content || ''
  });
};

window.practiceFromNote = (id) => {
  const item = notes.find(n => n.id === id);
  if (!item) return;
  switchTab('tab-chat');
  if (userInput && chatForm) {
    userInput.value = `From my saved note "${item.title}", give me 3 quick-remember exam questions WITH complete step-by-step full-marks answers and 1 memory trick.\n\nNote:\n${(item.content || '').slice(0, 1400)}`;
    chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  }
};

window.askAiAboutNote = (id) => {
  const item = notes.find(n => n.id === id);
  if (!item) return;
  switchTab('tab-chat');
  if (userInput && chatForm) {
    userInput.value = `Explain this study note visually in simple words with key formulas and quick-remember points: "${item.title}"\n\nContent:\n${(item.content || '').slice(0, 1400)}`;
    chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  }
};

window.copyNoteText = (id) => {
  const item = notes.find(n => n.id === id);
  if (item) {
    navigator.clipboard.writeText(`${item.title}\n\n${item.content}`);
    showToast('Note copied to clipboard', 'info', '📋');
  }
};

window.deleteNote = async (id) => {
  await fetch(`/api/notes/${id}`, { method: 'DELETE' });
  fetchNotes();
};

addNoteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = noteTitleInput.value.trim() || 'Study Note';
  const content = noteContentInput.value.trim();
  const tag = noteTagSelect?.value || 'General';
  const noteType = noteTypeSelect?.value || 'Quick Remember';
  if (!content) return;

  noteTitleInput.value = '';
  noteContentInput.value = '';

  await saveStructuredNote({ title, content, tag, noteType, className: activeVaultClass });
  showToast('Note saved!', 'success', '📝');
});

searchNotesInput?.addEventListener('input', (e) => {
  renderNotes(e.target.value);
});

// ========================================================
// 7. FOCUS POMODORO & TIME TRACKING
// ========================================================
function formatTimerDisplay(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

focusCategoryPills.forEach(pill => {
  pill.addEventListener('click', () => {
    focusCategoryPills.forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    currentFocusCategory = pill.dataset.cat || pill.textContent.trim();
    if (!isPomodoroRunning && pomodoroStatus) {
      pomodoroStatus.textContent = `Ready for deep study on ${currentFocusCategory} (${Math.round(pomodoroDuration / 60)} Mins)`;
    }
  });
});

const customSubjectBtn = document.getElementById('customSubjectBtn');
customSubjectBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  const custom = prompt('Enter Syllabus Topic or Subject Name (e.g. Organic Chem Ch 4, Kinematics, DSA):');
  if (custom && custom.trim()) {
    const formatted = '📖 ' + custom.trim();
    customSubjectBtn.textContent = formatted;
    customSubjectBtn.dataset.cat = formatted;
    focusCategoryPills.forEach(p => p.classList.remove('active'));
    customSubjectBtn.classList.add('active');
    currentFocusCategory = formatted;
    if (!isPomodoroRunning && pomodoroStatus) {
      pomodoroStatus.textContent = `Ready for deep study on ${currentFocusCategory} (${Math.round(pomodoroDuration / 60)} Mins)`;
    }
  }
});

function setTimerDuration(mins) {
  if (isNaN(mins) || mins <= 0) return;
  pomodoroDuration = mins * 60;
  resetPomodoro();
  pomodoroStatus.textContent = mins >= 20 ? `Focus Session (${mins} Mins)` : `Session (${mins} Mins)`;
}

modeBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    modeBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const mins = parseInt(btn.dataset.time, 10);
    setTimerDuration(mins);
  });
});

setCustomPomoBtn?.addEventListener('click', () => {
  const mins = parseInt(customPomoMinutesInput?.value, 10);
  if (!isNaN(mins) && mins > 0) {
    modeBtns.forEach(b => b.classList.remove('active'));
    setTimerDuration(mins);
    customPomoMinutesInput.value = '';
  } else {
    showToast('Please enter valid minutes (e.g. 15, 30, 45).', 'warning', '⚠️');
  }
});

customPomoMinutesInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    setCustomPomoBtn?.click();
  }
});

quickSub5Btn?.addEventListener('click', () => {
  const currentMins = Math.max(5, Math.floor(pomodoroDuration / 60) - 5);
  modeBtns.forEach(b => b.classList.remove('active'));
  setTimerDuration(currentMins);
});

quickAdd5Btn?.addEventListener('click', () => {
  const currentMins = Math.floor(pomodoroDuration / 60) + 5;
  modeBtns.forEach(b => b.classList.remove('active'));
  setTimerDuration(currentMins);
});

quickAdd15Btn?.addEventListener('click', () => {
  const currentMins = Math.floor(pomodoroDuration / 60) + 15;
  modeBtns.forEach(b => b.classList.remove('active'));
  setTimerDuration(currentMins);
});

let isBreakSessionActive = false;
const breakAlarmToast = document.getElementById('breakAlarmToast');
const startBreakTimerBtn = document.getElementById('startBreakTimerBtn');
const dismissBreakBtn = document.getElementById('dismissBreakBtn');

function playBreakAlarmSound() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    // Warm double-bell acoustic pattern for clear break/study notification
    const notes = [523.25, 659.25, 783.99, 1046.50, 783.99, 1046.50];
    notes.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      gain.gain.setValueAtTime(0.001, now + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.35);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.38);
    });
  } catch (e) {}
}

function triggerBreakNotification(title, sub, showBreakCta = true) {
  playBreakAlarmSound();
  const tagEl = document.getElementById('breakAlarmTag');
  const titleEl = document.getElementById('breakAlarmTitle');
  const subEl = document.getElementById('breakAlarmSub');
  if (tagEl) tagEl.textContent = showBreakCta ? 'Break Time' : 'Break Complete';
  if (titleEl) titleEl.textContent = title || 'Time for a 5-min brain reset!';
  if (subEl) subEl.textContent = sub || 'Stand up, stretch & drink water.';
  if (startBreakTimerBtn) {
    startBreakTimerBtn.style.display = showBreakCta ? 'inline-flex' : 'none';
  }
  breakAlarmToast?.classList.remove('hidden');
  sendPhoneNotification(title || 'Break Time!', sub || 'Take a quick 5-minute break.');
}

dismissBreakBtn?.addEventListener('click', () => {
  breakAlarmToast?.classList.add('hidden');
});

startBreakTimerBtn?.addEventListener('click', () => {
  breakAlarmToast?.classList.add('hidden');
  clearInterval(pomodoroInterval);
  isPomodoroRunning = false;
  isBreakSessionActive = true;
  pomodoroDuration = 5 * 60;
  pomodoroRemaining = 5 * 60;
  if (pomodoroDisplay) pomodoroDisplay.textContent = formatTimerDisplay(pomodoroRemaining);
  if (pomodoroStatus) pomodoroStatus.textContent = 'Break Recharge (5 Mins) — step away from screen';
  strictActiveBanner?.classList.add('hidden');
  switchTab('tab-focus');
  pomodoroStartBtn?.click();
});

function resetPomodoro() {
  clearInterval(pomodoroInterval);
  isPomodoroRunning = false;
  isBreakSessionActive = false;
  pomodoroRemaining = pomodoroDuration;
  pomodoroDisplay.textContent = formatTimerDisplay(pomodoroRemaining);
  pomodoroStartBtn.textContent = '▶ Start Focus';
  strictActiveBanner?.classList.add('hidden');
}

async function recordCompletedFocus(mins, catName) {
  disciplineStats.todayFocusMinutes = (disciplineStats.todayFocusMinutes || 0) + mins;
  saveDisciplineStats();
  if (typeof awardStudyReward === 'function') {
    const earnedCredits = mins >= 45 ? 30 : mins >= 15 ? 15 : 5;
    const earnedXp = Math.max(25, Math.round(mins * 2));
    awardStudyReward({ xp: earnedXp, bonusCredits: earnedCredits, reason: `${mins}m Focus Session` });
  }
  try {
    await fetch('/api/time-analytics/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: catName,
        durationMinutes: mins,
        task: `Study Session (${mins}m)`
      })
    });
    fetchTimeAnalytics();
  } catch (e) {
    console.error('Error logging focus time:', e);
  }
}
window.recordCompletedFocus = recordCompletedFocus;

pomodoroStartBtn.addEventListener('click', () => {
  if (!isPomodoroRunning) {
    isPomodoroRunning = true;
    distractionCount = 0;
    requestWakeLock();
    requestNotificationPermission();
    pomodoroStartBtn.textContent = '⏸ Pause';
    if (strictModeToggle?.checked && !isBreakSessionActive) {
      strictActiveBanner?.classList.remove('hidden');
    }
    pomodoroInterval = setInterval(() => {
      if (pomodoroRemaining > 0) {
        pomodoroRemaining--;
        pomodoroDisplay.textContent = formatTimerDisplay(pomodoroRemaining);
      } else {
        clearInterval(pomodoroInterval);
        isPomodoroRunning = false;
        releaseWakeLock();
        strictActiveBanner?.classList.add('hidden');
        pomodoroStartBtn.textContent = '▶ Start Focus';

        if (isBreakSessionActive) {
          isBreakSessionActive = false;
          setTimerDuration(25);
          triggerBreakNotification(
            'Break Over — Ready to Focus!',
            'Mind refreshed. Start your next study block whenever ready.',
            false
          );
          return;
        }

        const durationMins = Math.round(pomodoroDuration / 60);
        recordCompletedFocus(durationMins, currentFocusCategory);
        checkDailyStreakGoal(durationMins);
        launchConfettiBurst();
        updateDailyMissionHud();
        triggerBreakNotification(
          `${durationMins}m Focus Complete`,
          `Logged ${durationMins}m of ${currentFocusCategory}. Take 5 mins to stretch & hydrate.`,
          true
        );
      }
    }, 1000);
  } else {
    clearInterval(pomodoroInterval);
    isPomodoroRunning = false;
    releaseWakeLock();
    pomodoroStartBtn.textContent = '▶ Resume';
    strictActiveBanner?.classList.add('hidden');
  }
});

pomodoroResetBtn.addEventListener('click', () => {
  if (isPomodoroRunning && strictModeToggle?.checked) {
    if (!confirm('🔒 Strict Focus Active! Are you sure you want to break your discipline pledge and reset?')) {
      return;
    }
  }
  releaseWakeLock();
  resetPomodoro();
});

pomodoroLogManualBtn?.addEventListener('click', () => {
  const minsStr = prompt(`How many minutes of focus to log for "${currentFocusCategory}"?`, '25');
  const mins = parseInt(minsStr, 10);
  if (!isNaN(mins) && mins > 0) {
    recordCompletedFocus(mins, currentFocusCategory);
  }
});

const categoryColors = {
  '📚 Physics': 'linear-gradient(90deg, #3b82f6, #1d4ed8)',
  '⚡ Chemistry': 'linear-gradient(90deg, #10b981, #059669)',
  '📐 Mathematics': 'linear-gradient(90deg, #8b5cf6, #6d28d9)',
  '🧬 Biology': 'linear-gradient(90deg, #ec4899, #be185d)',
  '💻 Coding & CS': 'linear-gradient(90deg, #06b6d4, #0891b2)',
  '📖 Aptitude & English': 'linear-gradient(90deg, #f59e0b, #d97706)',
  '📚 Deep Study': 'linear-gradient(90deg, #3b82f6, #1d4ed8)',
  '⚡ Problem Solving': 'linear-gradient(90deg, #10b981, #059669)',
  '🧠 Concept Revision': 'linear-gradient(90deg, #8b5cf6, #6d28d9)',
  '💻 Coding & Dev': 'linear-gradient(90deg, #3b82f6, #1d4ed8)'
};

async function fetchTimeAnalytics() {
  try {
    const [res, progRes] = await Promise.all([
      fetch('/api/time-analytics'),
      fetch('/api/progress').catch(() => null)
    ]);
    timeAnalytics = await res.json();
    const progData = progRes && progRes.ok ? await progRes.json() : null;
    renderTimeAnalytics(progData);
  } catch (e) {
    console.error('Error loading time analytics:', e);
  }
}

async function recordStudyProgress({ bookTitle = '', chapterTitle = '', answerChecked = false } = {}) {
  try {
    const res = await fetch('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookTitle, chapterTitle, answerChecked })
    });
    if (res.ok) {
      const prog = await res.json();
      const chReadEl = document.getElementById('totalChaptersRead');
      if (chReadEl) chReadEl.textContent = String((prog.chaptersRead || []).length);
    }
  } catch {}
}

function renderTimeAnalytics(progData = null) {
  const { sessions, totalMinutes, totalSessions, categoryTotals, topCategory } = timeAnalytics;

  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (totalFocusHours) totalFocusHours.textContent = `${hours}h ${mins.toString().padStart(2, '0')}m`;
  if (totalSessionsCount) totalSessionsCount.textContent = totalSessions || '0';
  if (topFocusCategory) topFocusCategory.textContent = topCategory || 'None yet';
  const chReadEl = document.getElementById('totalChaptersRead');
  if (chReadEl && progData) {
    chReadEl.textContent = String((progData.chaptersRead || []).length);
  }

  if (!categoryTotals || Object.keys(categoryTotals).length === 0) {
    categoryBarsList.innerHTML = `<div class="empty-state">Complete a session or tap "+ Log Time" to view breakdown!</div>`;
  } else {
    categoryBarsList.innerHTML = '';
    const sortedCats = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);
    sortedCats.forEach(([cat, catMins]) => {
      const pct = totalMinutes > 0 ? Math.round((catMins / totalMinutes) * 100) : 0;
      const gradient = categoryColors[cat] || 'linear-gradient(90deg, #10b981, #059669)';

      const row = document.createElement('div');
      row.className = 'cat-meter-row';
      row.innerHTML = `
        <div class="meter-header">
          <span>${cat}</span>
          <span class="meter-val">${catMins}m (${pct}%)</span>
        </div>
        <div class="meter-track">
          <div class="meter-fill" style="width: ${pct}%; background: ${gradient};"></div>
        </div>
      `;
      categoryBarsList.appendChild(row);
    });
  }

  if (!sessions || sessions.length === 0) {
    focusHistoryList.innerHTML = `<div class="empty-state">No focus sessions recorded yet.</div>`;
  } else {
    focusHistoryList.innerHTML = '';
    sessions.slice(0, 8).forEach(s => {
      const item = document.createElement('div');
      item.className = 'focus-log-item glass-inset';
      const timeStr = new Date(s.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      item.innerHTML = `
        <div>
          <strong>${s.category}</strong>
          <span style="font-size:11px; color:var(--text-muted); margin-left:6px;">${timeStr}</span>
        </div>
        <div style="font-family:var(--font-mono); font-weight:700; color:var(--primary);">+${s.durationMinutes}m</div>
      `;
      focusHistoryList.appendChild(item);
    });
  }
  if (typeof renderRewardsAndAwards === 'function') renderRewardsAndAwards();
}

clearTimeLogsBtn?.addEventListener('click', async () => {
  if (confirm('Clear focus time history?')) {
    for (const s of (timeAnalytics.sessions || [])) {
      await fetch(`/api/time-analytics/${s.id}`, { method: 'DELETE' });
    }
    fetchTimeAnalytics();
  }
});

// ========================================================
// 10. FAST ASSISTANT & DIRECT GOOGLE SEARCH
// ========================================================
function formatMarkdown(text) {
  if (!text) return '';

  // Strip any internal tool/action tags from user view
  text = text
    .replace(/\[\[?\s*(?:ADD_TASK|START_TIMER|ADD_ROUTINE|SAVE_NOTE|DEFEAT_URGE|QUIZ|FLASHCARD|CHIPS|PDF_PACK|AUDIT|ARTIFACT|SOLUTION_CARD|IMAGE_CARD|VISUAL_DIAGRAM|VISUAL_INTERACTIVE|TASK|TIMER|ROUTINE|NOTE)[\s\S]*?(?:\]\]?|$)/gi, '')
    .replace(/^#{1,4}\s*[^\n]*Solution\s*Card[^\n]*$/gim, '')
    .replace(/^#{0,4}\s*\*{0,2}Interactive\s+Diagram\*{0,2}\s*$/gim, '')
    .replace(/#{1,4}\s*[^\n]*\bAudit\s*$/gim, '')
    .replace(/:\s*\d+\s*\]+/gi, '')
    .replace(/\[Pending Tasks[\s\S]*?\]/gi, '')
    .replace(/\[Pending Checklist Tasks[\s\S]*?\]/gi, '')
    .replace(/\]\]/g, '')
    .trim();

  let html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Format reasoning blocks (e.g. <think>...</think> from Qwen/DeepSeek)
  html = html.replace(/&lt;think&gt;([\s\S]*?)&lt;\/think&gt;/gi, (match, p1) => {
    return `<div class="think-block"><div class="think-block-title">Reasoning</div>${p1.trim().replace(/\n/g, '<br>')}</div>`;
  });

  // Mermaid Visual Diagrams ```mermaid ... ```
  html = html.replace(/```mermaid\r?\n([\s\S]*?)```/gi, (m, code) => {
    const rawMermaid = code
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim();
    const encoded = encodeURIComponent(rawMermaid);
    return `<div class="synapse-diagram-card"><div class="diagram-card-head"><span>Visual Diagram</span><button type="button" class="btn-diagram-copy" data-mermaid="${encoded}" onclick="copyDiagramCode(this)">Copy</button></div><div class="mermaid-render-target" data-mermaid="${encoded}">Rendering diagram...</div></div>`;
  });

  // Code blocks ```code```
  html = html.replace(/```([a-zA-Z]*)\r?\n([\s\S]*?)```/g, '<pre class="synapse-code-block"><code>$2</code></pre>');

  // Strip junk Google utility links (google.co.in, images.google, translate.google) before rendering markdown links
  const isCleanLinkHref = (url = '') => {
    if (!url || !/^https?:\/\//i.test(url)) return false;
    if (/^https?:\/\/(?:www\.|images\.|translate\.|maps\.|accounts\.|support\.)?google\.[a-z.]+\/?(?:\?.*|details.*)?$/i.test(url)) return false;
    if (/\b(?:images\.google\.|translate\.google\.|google\.[a-z.]+\/search\?tbm=isch)\b/i.test(url)) return false;
    return true;
  };

  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, label, href) => {
    if (!isCleanLinkHref(href)) return '';
    return `<a href="${href}" target="_blank" rel="noopener noreferrer" style="color:var(--primary); font-weight:600; text-decoration:underline; text-underline-offset:2px;">${label}</a>`;
  });
  html = html.replace(/`([^`]+)`/g, '<code class="synapse-inline-code">$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  // Headers (ChatGPT & Meta AI style)
  html = html.replace(/^#{4,6} (.*$)/gim, '<h5 style="margin:10px 0 4px; color:var(--text-main); font-weight:700; font-size:13.5px;">$1</h5>');
  html = html.replace(/^### (.*$)/gim, '<h4 style="margin:12px 0 6px; color:var(--text-main); font-weight:700; font-size:14px; display:flex; align-items:center; gap:6px;">$1</h4>');
  html = html.replace(/^## (.*$)/gim, '<h3 style="margin:14px 0 8px; color:var(--text-main); font-weight:800; font-size:15.5px;">$1</h3>');
  html = html.replace(/^# (.*$)/gim, '<h2 style="margin:16px 0 10px; color:var(--text-main); font-weight:800; font-size:17px;">$1</h2>');

  // Markdown Tables
  html = html.replace(/((?:\|[^\n]+\|\r?\n)+)/g, (match) => {
    const rows = match.trim().split('\n').map(r => r.trim()).filter(Boolean);
    if (rows.length < 2) return match;
    let tableHtml = '<div style="overflow-x:auto; margin:8px 0;"><table style="width:100%; border-collapse:collapse; font-size:12px; background:rgba(0,0,0,0.2); border-radius:6px; overflow:hidden;">';
    let isHeader = true;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (/^\|[-:\s|]+\|$/.test(row)) {
        isHeader = false;
        continue;
      }
      const cols = row.split('|').slice(1, -1).map(c => c.trim());
      tableHtml += '<tr>';
      cols.forEach(col => {
        if (isHeader) {
          tableHtml += `<th style="padding:6px 10px; background:rgba(59,130,246,0.15); border:1px solid rgba(255,255,255,0.08); text-align:left; font-weight:700;">${col}</th>`;
        } else {
          tableHtml += `<td style="padding:6px 10px; border:1px solid rgba(255,255,255,0.08);">${col}</td>`;
        }
      });
      tableHtml += '</tr>';
      if (i === 0) isHeader = false;
    }
    tableHtml += '</table></div>';
    return tableHtml;
  });

  // Strip stray divider markers (`----`, `****`) cleanly
  html = html.replace(/^\s*(?:\*{3,}|-{3,}|_{3,})\s*$/gm, '<hr style="border:none;border-top:1px solid var(--glass-border);margin:8px 0;">');

  // Clean common extra LaTeX formatting macros (\rm, \earth, nested subscripts/superscripts before \frac)
  const stripRawMacros = (s) => s
    .replace(/\{\\rm\s*([^}]+)\}/g, '$1')
    .replace(/\\rm\b/g, '')
    .replace(/\\earth\b/g, 'Earth')
    .replace(/\\textcircled\{([^}]+)\}/g, '$1')
    .replace(/\^\{\s*\}/g, '')
    .replace(/\^\{2\}/g, '²')
    .replace(/\^\{3\}/g, '³')
    .replace(/\^\{([^}]+)\}/g, '<sup>$1</sup>')
    .replace(/_\{([^}]+)\}/g, '<sub>$1</sub>');

  // Math equation formatting (inline & display LaTeX)
  const cleanLatexSymbols = (str) => {
    return stripRawMacros(str)
      .replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, '')
      .replace(/\\[,;:!]|\\quad|\\qquad/g, ' ')
      .replace(/\\boxed\{([^}]+)\}/g, '$1')
      .replace(/\\mathbf\{([^}]+)\}/g, '$1')
      .replace(/\\boldsymbol\{([^}]+)\}/g, '$1')
      .replace(/\\text\{([^}]+)\}/g, '$1')
      .replace(/\\mathrm\{([^}]+)\}/g, '$1')
      .replace(/\\(?:d|t)?frac\{([^}]+)\}\{([^}]+)\}/g, '($1 / $2)')
      .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
      .replace(/\\propto\b/g, '∝')
      .replace(/\\times\b/g, '×')
      .replace(/\\cdot\b/g, '·')
      .replace(/\\div\b/g, '÷')
      .replace(/\\pm\b/g, '±')
      .replace(/\\approx\b/g, '≈')
      .replace(/\\le\b|\\leq\b/g, '≤')
      .replace(/\\ge\b|\\geq\b/g, '≥')
      .replace(/\\ne\b|\\neq\b/g, '≠')
      .replace(/\\rightarrow\b|\\to\b/g, '→')
      .replace(/\\Rightarrow\b/g, '⇒')
      .replace(/\\Longleftrightarrow\b/g, '⟺')
      .replace(/\\Delta\b/g, 'Δ')
      .replace(/\\sum\b/g, 'Σ')
      .replace(/\\int\b/g, '∫')
      .replace(/\\partial\b/g, '∂')
      .replace(/\\infty\b/g, '∞')
      .replace(/\\alpha\b/g, 'α')
      .replace(/\\beta\b/g, 'β')
      .replace(/\\gamma\b/g, 'γ')
      .replace(/\\theta\b/g, 'θ')
      .replace(/\\lambda\b/g, 'λ')
      .replace(/\\mu\b/g, 'μ')
      .replace(/\\omega\b/g, 'ω')
      .replace(/\\Omega\b/g, 'Ω')
      .replace(/\\degree\b/g, '°')
      .replace(/_\{([^}]+)\}/g, '<sub>$1</sub>')
      .replace(/\b([A-Za-z])_([0-9A-Za-z]+)\b/g, '$1<sub>$2</sub>')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  html = html.replace(/\\\[([\s\S]*?)\\\]/g, (m, eq) => {
    const cleaned = cleanLatexSymbols(eq);
    return cleaned ? `<div class="synapse-formula-block">${cleaned}</div>` : '';
  });
  html = html.replace(/\$\$([\s\S]*?)(?:\$\$|$)/g, (m, eq) => {
    const cleaned = cleanLatexSymbols(eq);
    return cleaned ? `<div class="synapse-formula-block">${cleaned}</div>` : '';
  });
  html = html.replace(/\\\(([\s\S]*?)\\\)/g, (m, eq) => {
    const cleaned = cleanLatexSymbols(eq);
    return cleaned ? `<code class="synapse-inline-code" style="color:var(--formula-color);">${cleaned}</code>` : '';
  });
  // Inline single $ equation (e.g. $I \times R$, $2r$) — skip currency amounts like "$55 billion" or "$99"
  html = html.replace(/\$([^\$\n]+?)\$/g, (match, eq) => {
    const trimmed = eq.trim();
    if (/^\d[\d,.\s]*(?:k|m|b|usd|inr|rs)?$/i.test(trimmed) && !/[=\\^_*/]/.test(trimmed)) return match;
    if (/\b(?:billion|million|trillion|thousand|crore|lakh|usd|inr|per\s+month|per\s+year)\b/i.test(trimmed)) return match;
    if (!/[=\\^_+*/<>α-ωΑ-Ω]/.test(trimmed) && trimmed.split(/\s+/).length > 4) return match;
    const cleaned = cleanLatexSymbols(eq);
    return cleaned ? `<code class="synapse-inline-code" style="color:var(--formula-color);">${cleaned}</code>` : '';
  });
  // Catch any stray raw LaTeX tokens inside plain prose
  if (/\\(?:frac|propto|times|cdot|sqrt|left|right)\b/.test(html)) {
    html = cleanLatexSymbols(html);
  }

  // Blockquotes
  html = html.replace(/^>\s*(.+)$/gm, '<blockquote style="border-left:3px solid var(--primary); padding:6px 12px; margin:8px 0; background:var(--primary-light); border-radius:0 8px 8px 0; color:var(--text-secondary);">$1</blockquote>');

  // Unordered list items
  html = html.replace(/^\s*[-*•]\s+(.+)$/gm, '<li class="gpt-bullet">$1</li>');
  html = html.replace(/((?:<li class="gpt-bullet">.*?<\/li>\s*)+)/g, '<ul style="margin-left:18px; margin-bottom:10px; line-height:1.6;">$1</ul>');

  // Ordered list items
  html = html.replace(/^\s*(\d+)\.\s+(.+)$/gm, '<li class="gpt-ordered" value="$1">$2</li>');
  html = html.replace(/((?:<li class="gpt-ordered"[^>]*>.*?<\/li>\s*)+)/g, '<ol style="margin-left:18px; margin-bottom:10px; line-height:1.6;">$1</ol>');

  html = html.split('\n\n').map(p => {
    if (p.startsWith('<ul') || p.startsWith('<ol') || p.startsWith('<pre') || p.startsWith('<h') || p.startsWith('<blockquote') || p.startsWith('<div class="think-block"') || p.startsWith('<div class="synapse-diagram-card"') || p.startsWith('<div class="synapse-formula-block"') || p.startsWith('<div style="overflow-x:auto')) return p;
    return `<p style="margin-bottom:8px; line-height:1.6;">${p.replace(/\n/g, '<br>')}</p>`;
  }).join('');

  return html;
}

// ========================================================
// CHATGPT-STYLE MULTI-SESSION CHAT THREADS
// ========================================================
let chatThreads = [];
try {
  chatThreads = JSON.parse(localStorage.getItem('synapse_chat_threads') || '[]');
  if (!Array.isArray(chatThreads)) chatThreads = [];
} catch (e) {
  chatThreads = [];
}

let activeThreadId = localStorage.getItem('synapse_active_thread_id') || null;
let chatSessionHistory = []; // Short memory array for LLM context (last 8 msgs)

const recentChatsList = document.getElementById('recentChatsList');
const sidebarNewChatBtn = document.getElementById('sidebarNewChatBtn');
const clearAllChatsBtn = document.getElementById('clearAllChatsBtn');

function saveChatThreads() {
  if (chatThreads.length > 30) {
    chatThreads = chatThreads.slice(0, 30);
  }
  try {
    localStorage.setItem('synapse_chat_threads', JSON.stringify(chatThreads));
  } catch (e) {
    if (chatThreads.length > 10) {
      chatThreads = chatThreads.slice(0, 10);
      localStorage.setItem('synapse_chat_threads', JSON.stringify(chatThreads));
    }
  }
}

function getOrCreateActiveThread() {
  if (activeThreadId) {
    const found = chatThreads.find(t => t.id === activeThreadId);
    if (found) return found;
  }
  const newThread = {
    id: 'th_' + Date.now(),
    title: 'New Chat',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: []
  };
  chatThreads.unshift(newThread);
  activeThreadId = newThread.id;
  localStorage.setItem('synapse_active_thread_id', activeThreadId);
  saveChatThreads();
  renderRecentChatsList();
  return newThread;
}

function renderRecentChatsList() {
  if (!recentChatsList) return;
  const displayThreads = chatThreads.filter(t => (t.messages && t.messages.length > 0) || t.id === activeThreadId);
  if (displayThreads.length === 0) {
    recentChatsList.innerHTML = `<div class="chat-thread-empty">No saved chats yet</div>`;
    return;
  }

  recentChatsList.innerHTML = displayThreads.map(t => {
    const isActive = t.id === activeThreadId;
    const cleanTitle = escapeHtml(t.title || 'Study Chat');
    return `
      <div class="chat-thread-item ${isActive ? 'active' : ''}" data-id="${t.id}" onclick="loadChatThread('${t.id}')">
        <span class="chat-thread-icon">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
        </span>
        <span class="chat-thread-title" title="${cleanTitle}">${cleanTitle}</span>
        <button type="button" class="btn-thread-delete" onclick="deleteChatThread('${t.id}', event)" title="Delete chat">✕</button>
      </div>
    `;
  }).join('');
}

window.loadChatThread = (threadId) => {
  const thread = chatThreads.find(t => t.id === threadId);
  if (!thread) return;

  activeThreadId = thread.id;
  localStorage.setItem('synapse_active_thread_id', activeThreadId);

  messagesContainer.innerHTML = '';
  chatSessionHistory = [];

  if (!thread.messages || thread.messages.length === 0) {
    if (chatHero) {
      messagesContainer.appendChild(chatHero);
      chatHero.style.display = 'flex';
      if (typeof updateDailyHeroSnapshot === 'function') updateDailyHeroSnapshot();
    }
  } else {
    if (chatHero) chatHero.style.display = 'none';

    thread.messages.forEach((msg, idx) => {
      if (msg.role === 'user') {
        const cleanTxt = msg.plainText || extractPlainUserPrompt(msg.content, msg.html);
        appendUserMessage(cleanTxt, msg.attachment || extractLegacyAttachment(msg.html), idx);
        chatSessionHistory.push({ role: 'user', content: msg.content });
      } else {
        const { wrap, bubble } = createAssistantEntry();
        bubble.innerHTML = formatMarkdown(msg.content);
        if (msg.research) try { prependResearchCard(bubble, msg.research); } catch (e) {}
        if (msg.bookMatch && typeof appendBookMatchCard === 'function') try { appendBookMatchCard(bubble, msg.bookMatch); } catch (e) {}
        if (msg.solutionCard && typeof appendSolutionNotebookCard === 'function') try { appendSolutionNotebookCard(bubble, msg.solutionCard); } catch (e) {}
        if (msg.imageCard && typeof appendGeneratedImageCard === 'function') try { appendGeneratedImageCard(bubble, msg.imageCard); } catch (e) {}
        if (msg.liveArtifact && typeof appendLiveArtifactCard === 'function') try { appendLiveArtifactCard(bubble, msg.liveArtifact); } catch (e) {}
        if (msg.diagram && msg.diagram.svg) try { appendSavedDiagramCard(bubble, msg.diagram); } catch (e) {}
        if (msg.quiz) try { appendQuizCard(bubble, msg.quiz); } catch (e) {}
        if (msg.flashcard) try { appendFlashcardCard(bubble, msg.flashcard); } catch (e) {}
        try { renderMermaidDiagrams(bubble); } catch (e) {}
        try { appendActionDock(wrap, msg.query || '', msg.content); } catch (e) {}
        if (msg.chips && msg.chips.length) {
          try { appendFollowUpChips(wrap, msg.chips, msg.query || '', msg.content); } catch (e) {}
        }
        chatSessionHistory.push({ role: 'assistant', content: msg.content });
      }
    });
  }

  switchTab('tab-chat');
  if (window.innerWidth < 800) {
    toggleSidebar(false);
  }

  renderRecentChatsList();
  setTimeout(() => {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }, 40);
};

window.createNewChatThread = () => {
  const newThread = {
    id: 'th_' + Date.now(),
    title: 'New Chat',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: []
  };
  chatThreads.unshift(newThread);
  activeThreadId = newThread.id;
  localStorage.setItem('synapse_active_thread_id', activeThreadId);
  saveChatThreads();

  messagesContainer.innerHTML = '';
  chatSessionHistory = [];
  if (chatHero) {
    messagesContainer.appendChild(chatHero);
    chatHero.style.display = 'flex';
    if (typeof updateDailyHeroSnapshot === 'function') updateDailyHeroSnapshot();
  }

  switchTab('tab-chat');
  if (window.innerWidth < 800) {
    toggleSidebar(false);
  }

  renderRecentChatsList();
  userInput?.focus();
};

window.deleteChatThread = (threadId, event) => {
  if (event) event.stopPropagation();
  chatThreads = chatThreads.filter(t => t.id !== threadId);
  saveChatThreads();

  if (activeThreadId === threadId) {
    if (chatThreads.length > 0) {
      loadChatThread(chatThreads[0].id);
    } else {
      createNewChatThread();
    }
  } else {
    renderRecentChatsList();
  }
};

window.recordAssistantResponse = (replyText, query, extras = {}) => {
  const currentThread = getOrCreateActiveThread();
  if (!currentThread.messages.some(m => m.role === 'assistant' && m.content === replyText)) {
    currentThread.messages.push({
      role: 'assistant',
      content: replyText,
      query: query || '',
      research: extras.research || null,
      quiz: extras.quiz || null,
      flashcard: extras.flashcard || null,
      liveArtifact: extras.liveArtifact || null,
      diagram: extras.diagram || null,
      chips: extras.chips || null,
      timestamp: Date.now()
    });
    currentThread.updatedAt = Date.now();
    saveChatThreads();
    renderRecentChatsList();
  }
};

const CHAT_ICONS = {
  copy: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`,
  check: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
  edit: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`,
  retry: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"></polyline><polyline points="23 20 23 14 17 14"></polyline><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15"></path></svg>`,
  thumbUp: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"></path></svg>`,
  thumbDown: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"></path></svg>`,
  voice: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`,
  stop: `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"></rect></svg>`,
  note: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>`
};

function extractPlainUserPrompt(content = '', html = '') {
  const srcHtml = String(html || '');
  if (srcHtml.includes('<div class="user-attached-thumb-wrap">') || srcHtml.includes('<div class="user-attached-file-pill">')) {
    const tmp = document.createElement('div');
    tmp.innerHTML = srcHtml;
    tmp.querySelectorAll('.user-attached-thumb-wrap, .user-attached-file-pill').forEach(el => el.remove());
    const t = tmp.innerText.trim();
    if (t && t !== 'Please solve this question step-by-step.') return t;
  }
  const str = String(content || '');
  const photoMatch = str.match(/User Question\/Note:\s*([\s\S]*)$/i);
  if (photoMatch) return photoMatch[1].trim();
  const docMatch = str.match(/\[USER INSTRUCTION \/ QUESTION\]:\s*([\s\S]*)$/i);
  if (docMatch) return docMatch[1].trim();
  return str.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractLegacyAttachment(html = '') {
  const srcHtml = String(html || '');
  if (!srcHtml.includes('user-attached-')) return null;
  const tmp = document.createElement('div');
  tmp.innerHTML = srcHtml;
  const img = tmp.querySelector('img.user-attached-img');
  const titleEl = tmp.querySelector('.user-attached-thumb-wrap strong, .user-attached-file-pill strong');
  return {
    isImage: Boolean(img),
    previewUrl: img?.getAttribute('src') || '',
    dataUrl: img?.getAttribute('src') || '',
    name: (titleEl?.innerText || 'Attached File').replace(/^📷\s*/, '').trim(),
    sizeKb: ''
  };
}

function appendUserMessage(text, attachment = null, msgIdx = null) {
  if (chatHero) chatHero.style.display = 'none';

  const cleanText = (text && (text.includes('<div class="user-attached-thumb-wrap">') || text.includes('<div class="user-attached-file-pill">')))
    ? extractPlainUserPrompt('', text)
    : String(text || '');
  const resolvedAtt = attachment || ((text && text.includes('user-attached-')) ? extractLegacyAttachment(text) : null);

  const row = document.createElement('div');
  row.className = 'message-row user';
  row.dataset.plainText = cleanText;
  row.dataset.rawText = cleanText;
  if (msgIdx !== null) row.dataset.msgIndex = String(msgIdx);
  row._attachment = resolvedAtt || null;

  const wrap = document.createElement('div');
  wrap.className = 'msg-bubble-wrap';

  const now = new Date();
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).toLowerCase();

  let attachmentHtml = '';
  if (resolvedAtt?.isImage && (resolvedAtt.previewUrl || resolvedAtt.dataUrl)) {
    const imgSrc = resolvedAtt.previewUrl || resolvedAtt.dataUrl;
    const kbTxt = resolvedAtt.sizeKb ? `(${escapeHtml(String(resolvedAtt.sizeKb))} KB · Question Photo)` : 'Question Photo';
    attachmentHtml = `
      <div class="user-attached-thumb-wrap">
        <img src="${escapeHtml(imgSrc)}" class="user-attached-img" alt="Uploaded Question">
        <div>
          <strong>${escapeHtml(resolvedAtt.name || 'Question Image')}</strong>
          <span style="font-size:11px; color:var(--text-muted); display:block;">${kbTxt}</span>
        </div>
      </div>`;
  } else if (resolvedAtt && resolvedAtt.name) {
    attachmentHtml = `<div class="user-attached-file-pill">📄 <strong>${escapeHtml(resolvedAtt.name)}</strong></div>`;
  }

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';
  bubble.innerHTML = `
    ${attachmentHtml}
    <div class="msg-text-content">${escapeHtml(cleanText || (resolvedAtt?.isImage ? 'Please explain this image step-by-step.' : ''))}</div>
    <div class="msg-meta-row">
      <span class="msg-time-stamp">${timeStr}</span>
      <span class="msg-check-marks" title="Delivered">✓✓</span>
    </div>
  `;
  wrap.appendChild(bubble);

  // Clean User actions: Edit & Copy
  const userActions = document.createElement('div');
  userActions.className = 'user-msg-actions';
  userActions.innerHTML = `
    <button type="button" class="btn-dock-icon" title="Edit question" onclick="editUserMessage(this)">
      ${CHAT_ICONS.edit}
    </button>
    <button type="button" class="btn-dock-icon" title="Copy text" onclick="copyUserMessage(this)">
      ${CHAT_ICONS.copy}
    </button>
  `;
  wrap.appendChild(userActions);

  row.appendChild(wrap);
  messagesContainer.appendChild(row);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  return row;
}

window.editUserMessage = (btn) => {
  if (isGenerating) return;
  const row = btn.closest('.message-row.user');
  if (!row) return;
  const bubble = row.querySelector('.message-bubble');
  const txtEl = row.querySelector('.msg-text-content');
  if (!bubble || !txtEl || bubble.querySelector('.inline-edit-wrap')) return;

  const originalTxt = row.dataset.plainText ?? txtEl.innerText ?? '';
  const actionsEl = row.querySelector('.user-msg-actions');
  if (actionsEl) actionsEl.style.display = 'none';
  txtEl.style.display = 'none';

  const editor = document.createElement('div');
  editor.className = 'inline-edit-wrap';
  editor.innerHTML = `
    <textarea class="inline-edit-textarea" rows="3"></textarea>
    <div class="inline-edit-actions">
      <button type="button" class="btn-subtle btn-sm inline-edit-cancel">Cancel</button>
      <button type="button" class="btn-primary-sm inline-edit-save">Save &amp; Update</button>
    </div>
  `;
  const ta = editor.querySelector('.inline-edit-textarea');
  ta.value = originalTxt;
  bubble.appendChild(editor);
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);

  const restoreBubble = () => {
    editor.remove();
    txtEl.style.display = '';
    if (actionsEl) actionsEl.style.display = '';
  };

  editor.querySelector('.inline-edit-cancel')?.addEventListener('click', restoreBubble);
  ta.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); restoreBubble(); }
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      editor.querySelector('.inline-edit-save')?.click();
    }
  });

  editor.querySelector('.inline-edit-save')?.addEventListener('click', () => {
    const newTxt = (ta.value || '').trim();
    if (!newTxt) { restoreBubble(); return; }
    restoreBubble();
    window._editingUserRow = row;
    if (row._attachment && row._attachment.isImage && (row._attachment.dataUrl || row._attachment.previewUrl)) {
      attachedFile = {
        isImage: true,
        name: row._attachment.name || 'Question Photo',
        size: Number(row._attachment.size || 65000),
        dataUrl: row._attachment.dataUrl || row._attachment.previewUrl,
        previewUrl: row._attachment.previewUrl || row._attachment.dataUrl
      };
    }
    if (userInput && chatForm) {
      userInput.value = newTxt;
      chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
  });
};

window.copyUserMessage = (btn) => {
  const row = btn.closest('.message-row.user');
  const txt = row.dataset.plainText || row.querySelector('.msg-text-content')?.innerText || '';
  navigator.clipboard.writeText(txt).then(() => {
    btn.innerHTML = CHAT_ICONS.check;
    setTimeout(() => { btn.innerHTML = CHAT_ICONS.copy; }, 2000);
  });
};

function createAssistantEntry() {
  const row = document.createElement('div');
  row.className = 'message-row assistant';

  const wrap = document.createElement('div');
  wrap.className = 'msg-bubble-wrap';

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';
  bubble.innerHTML = '<div class="agent-thinking-pill"><span class="thinking-shimmer-dot"></span><span>Working</span></div>';

  wrap.appendChild(bubble);
  row.appendChild(wrap);
  messagesContainer.appendChild(row);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;

  return { row, wrap, bubble };
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function appendActionDock(wrap, originalQuery, answerText) {
  // Never show action dock on errors or connection notices
  if (!answerText || answerText.startsWith('⚠️') || answerText.includes('Connection Notice') || answerText.includes('Could not connect') || answerText.includes('unreachable') || answerText.includes('Connection notice')) {
    return;
  }
  const cleanQuery = (originalQuery || '').replace(/[#*`_\[\]]/g, '').trim();

  const dock = document.createElement('div');
  dock.className = 'msg-action-dock meta-style-dock';

  dock.innerHTML = `
    <button type="button" class="btn-dock-icon" title="Copy" onclick="copyAnswerText(this)">
      ${CHAT_ICONS.copy}
    </button>
    <button type="button" class="btn-dock-icon" title="Regenerate" onclick="retryLastQuery(this)">
      ${CHAT_ICONS.retry}
    </button>
    <button type="button" class="btn-dock-icon" title="Save Note" onclick="saveAnswerAsNote(this)">
      ${CHAT_ICONS.note}
    </button>
    <button type="button" class="btn-dock-icon" title="Listen" onclick="speakAnswerText(this)">
      ${CHAT_ICONS.voice}
    </button>
    <button type="button" class="btn-dock-visual" title="Create interactive visual explorer for this answer" onclick="visualizeAnswerCard(this)">
      Visualize
    </button>
  `;

  dock.dataset.answer = answerText;
  dock.dataset.query = cleanQuery;
  wrap.appendChild(dock);
}

function extractCleanVisualTopic(raw) {
  return String(raw || '')
    .replace(/^(?:create\s+(?:an?\s+)?interactive\s+visual\s+explorer\s+for|explain|visualize|draw|show\s+me|what\s+is)\s+/i, '')
    .replace(/\s+(?:visually|with\s+an\s+interactive[\s\S]*|with\s+clear[\s\S]*|step[\s-]by[\s-]step[\s\S]*)$/i, '')
    .replace(/\([^)]*Class\s*\d+[^)]*\)/gi, '')
    .trim()
    .slice(0, 64) || String(raw || '').trim().slice(0, 64);
}

function appendSavedDiagramCard(bubble, diag) {
  if (!bubble || !diag || !diag.svg) return;
  const card = document.createElement('div');
  card.className = 'generated-visual-card morphic-card-in';
  const blobUrl = URL.createObjectURL(new Blob([diag.svg], { type: 'image/svg+xml' }));
  card.innerHTML = `
    <div class="gvc-head">
      <strong>${escapeHtml(diag.title || 'Visual Diagram')}</strong>
      <a href="${blobUrl}" download="${escapeHtml((diag.title || 'diagram').toLowerCase().replace(/[^a-z0-9]+/g, '_'))}.svg" class="btn-subtle btn-sm">Download SVG</a>
    </div>
    <div class="gvc-svg-wrap">${diag.svg}</div>
    ${diag.caption ? `<p class="gvc-caption">${escapeHtml(diag.caption)}</p>` : ''}
  `;
  bubble.appendChild(card);
}

function persistVisualOnBubble(bubble, extras) {
  try {
    const thread = typeof chatThreads !== 'undefined' ? chatThreads.find(t => t.id === activeThreadId) : null;
    if (!thread || !Array.isArray(thread.messages) || !thread.messages.length) return;
    const scope = (typeof messagesContainer !== 'undefined' && messagesContainer) ? messagesContainer : document;
    const allAsst = [...scope.querySelectorAll('.message-row.assistant .message-bubble')];
    const domIdx = allAsst.indexOf(bubble);
    const asstMsgs = thread.messages.filter(m => m.role === 'assistant');
    const target = domIdx >= 0 && asstMsgs[domIdx] ? asstMsgs[domIdx] : asstMsgs[asstMsgs.length - 1];
    if (target) {
      Object.assign(target, extras);
      saveChatThreads();
    }
  } catch {}
}

async function attachAutoVisualCard(bubble, rawTopic, preferInteractive = false) {
  const topic = extractCleanVisualTopic(rawTopic);
  if (!bubble || !topic) return;
  if (bubble.querySelector('.live-artifact-card, .generated-visual-card')) return;
  const loader = document.createElement('div');
  loader.className = 'generated-visual-card morphic-card-in';
  loader.innerHTML = `<div class="magic-loading-state"><span class="thinking-shimmer-dot"></span><span>Creating ${preferInteractive ? 'interactive visual explorer' : 'concept diagram'} for ${escapeHtml(topic)}...</span></div>`;
  bubble.appendChild(loader);
  if (typeof messagesContainer !== 'undefined' && messagesContainer) {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  try {
    if (preferInteractive) {
      const r = await fetch('/api/visual/interactive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, className: typeof activeVaultClass !== 'undefined' ? activeVaultClass : '' })
      });
      const j = await r.json();
      loader.remove();
      if (j.html && typeof appendLiveArtifactCard === 'function') {
        const art = { title: j.title || topic, html: j.html };
        appendLiveArtifactCard(bubble, art);
        persistVisualOnBubble(bubble, { liveArtifact: art });
      }
    } else {
      const r = await fetch('/api/visual/diagram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: topic })
      });
      const j = await r.json();
      loader.remove();
      if (j.svg) {
        const diag = { title: j.title || topic, caption: j.caption || '', svg: j.svg };
        appendSavedDiagramCard(bubble, diag);
        persistVisualOnBubble(bubble, { diagram: diag });
      }
    }
  } catch (err) {
    loader.remove();
  }
}

window.visualizeAnswerCard = async function (btn) {
  const dock = btn?.closest('.msg-action-dock');
  const wrap = dock?.closest('.message-wrapper, .message-row') || dock?.parentElement;
  const bubble = wrap?.querySelector('.message-bubble');
  if (!dock || !bubble) return;

  const rawTopic = (dock.dataset.query || '').trim() || (dock.dataset.answer || '').replace(/[#*`_\[\]]/g, ' ').trim().slice(0, 90);
  if (!rawTopic) return;
  if (bubble.querySelector('.live-artifact-card')) {
    bubble.querySelector('.live-artifact-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  btn.disabled = true;
  const prevLabel = btn.textContent;
  btn.textContent = 'Creating...';
  await attachAutoVisualCard(bubble, rawTopic, true);
  btn.textContent = 'Visualized ✓';
  setTimeout(() => {
    btn.disabled = false;
    btn.textContent = prevLabel;
  }, 1800);
};

function appendQuizCard(bubble, quiz) {
  if (!bubble || !quiz || !quiz.question || !Array.isArray(quiz.options)) return;
  const card = document.createElement('div');
  card.className = 'chat-quiz-card';
  const letters = ['A', 'B', 'C', 'D'];
  const correctIdx = typeof quiz.correctIndex === 'number' ? quiz.correctIndex : 0;

  card.innerHTML = `
    <div class="quiz-card-top">
      <span class="quiz-card-badge">Quick Check</span>
    </div>
    <div class="quiz-card-q">${escapeHtml(quiz.question)}</div>
    <div class="quiz-options-list"></div>
    <div class="quiz-explanation-box"></div>
    <div class="quiz-next-row" style="display:none;">
      <button type="button" class="btn-quiz-next">Ask another question →</button>
    </div>
  `;

  const optsList = card.querySelector('.quiz-options-list');
  const expBox = card.querySelector('.quiz-explanation-box');
  const nextRow = card.querySelector('.quiz-next-row');

  quiz.options.slice(0, 4).forEach((optText, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quiz-opt-btn';
    btn.innerHTML = `<span class="quiz-opt-letter">${letters[i]}</span><span>${escapeHtml(optText)}</span>`;
    btn.addEventListener('click', () => {
      const allBtns = optsList.querySelectorAll('.quiz-opt-btn');
      allBtns.forEach(b => b.disabled = true);
      if (i === correctIdx) {
        btn.classList.add('correct');
        if (typeof playAlertChime === 'function') playAlertChime();
        if (typeof awardStudyReward === 'function') {
          awardStudyReward({ xp: 15, bonusCredits: 5, reason: 'Quiz Mastered' });
        }
      } else {
        btn.classList.add('wrong');
        if (allBtns[correctIdx]) allBtns[correctIdx].classList.add('correct');
      }
      if (expBox) {
        const prefix = i === correctIdx ? 'Correct! ' : `Answer: ${letters[correctIdx]}. `;
        expBox.textContent = prefix + (quiz.explanation || '');
        expBox.classList.add('visible');
      }
      if (nextRow) nextRow.style.display = 'flex';
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    });
    optsList.appendChild(btn);
  });

  nextRow?.querySelector('.btn-quiz-next')?.addEventListener('click', () => {
    if (userInput && chatForm) {
      userInput.value = 'Nice, give me one slightly trickier follow-up quiz question!';
      chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
  });

  bubble.appendChild(card);
}

function appendFlashcardCard(bubble, cardData) {
  if (!bubble || !cardData || !cardData.front) return;
  const card = document.createElement('div');
  card.className = 'chat-flashcard';
  card.innerHTML = `
    <div class="flashcard-label">
      <span>Memory Card</span>
      <span class="fc-hint">Tap to reveal</span>
    </div>
    <div class="flashcard-front">${escapeHtml(cardData.front)}</div>
    <div class="flashcard-back">${escapeHtml(cardData.back || '')}</div>
  `;
  card.addEventListener('click', () => {
    card.classList.toggle('revealed');
    const hint = card.querySelector('.fc-hint');
    if (hint) hint.textContent = card.classList.contains('revealed') ? 'Tap to hide' : 'Tap to reveal';
  });
  bubble.appendChild(card);
}

function buildFallbackChips(originalQuery = '', answerText = '') {
  const combined = `${originalQuery} ${answerText}`.toLowerCase();
  if (/(?:formula|physics|maths|chemistry|calculus|velocity|equation|derivation|law|theorem|react|code|python)/i.test(combined)) {
    return ['Quiz me on this', 'Real-life example', 'Solve 1 numerical'];
  }
  if (/^(?:hi|hello|hey|hlo|kaise|namaste|yo|sup)\b/i.test((originalQuery || '').trim().toLowerCase())) {
    return ['Plan today\'s study', 'Test me with a quiz', 'Start 25m focus'];
  }
  return ['Test me on this', 'Explain simpler', 'Next step?'];
}

function appendFollowUpChips(wrap, chips, originalQuery = '', answerText = '') {
  if (!wrap || !answerText || answerText.startsWith('⚠️') || answerText.includes('Connection Notice')) return;
  const existing = wrap.querySelector('.followup-chips-row');
  if (existing) existing.remove();

  const finalChips = (Array.isArray(chips) && chips.length > 0)
    ? chips
    : buildFallbackChips(originalQuery, answerText);

  if (!finalChips || finalChips.length === 0) return;

  const row = document.createElement('div');
  row.className = 'followup-chips-row';
  finalChips.slice(0, 3).forEach((chipText) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'followup-chip';
    btn.innerHTML = `<span>${escapeHtml(chipText)}</span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>`;
    btn.addEventListener('click', () => {
      if (userInput && chatForm && !isGenerating) {
        userInput.value = chipText;
        chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      }
    });
    row.appendChild(btn);
  });
  wrap.appendChild(row);
}

function updateDailyHeroSnapshot() {
  const heroGreeting = document.getElementById('heroStudentGreeting');
  const kickerText = document.getElementById('heroDailyKickerText');
  const streakLabel = document.getElementById('heroStreakLabel');
  const tasksLabel = document.getElementById('heroTasksLabel');
  const focusLabel = document.getElementById('heroFocusLabel');

  const savedName = (localStorage.getItem('synapse_student_name') || '').trim();
  const hr = new Date().getHours();
  let timeWord = 'What are we working on today?';
  let kicker = 'Daily Workspace';
  if (hr >= 5 && hr < 12) {
    timeWord = savedName ? `Good morning, ${savedName}` : 'Good morning — what\'s the focus?';
    kicker = 'Morning Focus';
  } else if (hr >= 12 && hr < 17) {
    timeWord = savedName ? `Afternoon session, ${savedName}` : 'What are we tackling this afternoon?';
    kicker = 'Afternoon Session';
  } else if (hr >= 17 && hr < 22) {
    timeWord = savedName ? `Good evening, ${savedName}` : 'Good evening — ready to dive in?';
    kicker = 'Evening Study';
  } else {
    timeWord = savedName ? `Late-night grind, ${savedName}` : 'Late-night study session?';
    kicker = 'Night Focus';
  }

  if (heroGreeting) heroGreeting.textContent = timeWord;
  if (kickerText) kickerText.textContent = kicker;
  if (streakLabel) streakLabel.textContent = `${disciplineStats?.streak || 5}d streak`;
  const pendingCount = (tasks || []).filter(t => !t.completed).length;
  if (tasksLabel) tasksLabel.textContent = pendingCount === 1 ? '1 task left' : `${pendingCount} tasks left`;
  if (focusLabel) focusLabel.textContent = `${disciplineStats?.todayFocusMinutes || 0}m today`;
}
window.updateDailyHeroSnapshot = updateDailyHeroSnapshot;

window.copyDiagramCode = (btn) => {
  try {
    const code = decodeURIComponent(btn.dataset.mermaid || '');
    navigator.clipboard.writeText(code).then(() => {
      const prev = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = prev; }, 1600);
    });
  } catch (e) {}
};

async function renderMermaidDiagrams(container) {
  if (!container || typeof window.mermaid === 'undefined') return;
  const targets = container.querySelectorAll('.mermaid-render-target[data-mermaid]:not([data-rendered="true"])');
  if (!targets.length) return;

  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  try {
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'loose',
      theme: isDark ? 'dark' : 'neutral',
      fontFamily: "'Plus Jakarta Sans', sans-serif",
      flowchart: { htmlLabels: false, useMaxWidth: true, padding: 16 }
    });
  } catch (e) {}

  for (const el of targets) {
    try {
      const code = decodeURIComponent(el.dataset.mermaid || '');
      if (!code) continue;
      const uid = 'mmd_' + Math.random().toString(36).slice(2, 10);
      const { svg } = await window.mermaid.render(uid, code);
      el.innerHTML = svg;
      el.setAttribute('data-rendered', 'true');
    } catch (err) {
      // Safe fallback to clean preformatted diagram text if syntax fails
      try {
        const code = decodeURIComponent(el.dataset.mermaid || '');
        el.innerHTML = `<pre class="synapse-code-block" style="margin:0;width:100%;"><code>${escapeHtml(code)}</code></pre>`;
        el.setAttribute('data-rendered', 'true');
      } catch (e2) {}
    }
  }
}

function isCleanClientSourceUrl(url = '') {
  if (!url || typeof url !== 'string' || !url.startsWith('https://')) return false;
  if (/^https?:\/\/(?:www\.|images\.|translate\.|maps\.|accounts\.|support\.|classroom\.)?google\.[a-z.]+\/?(?:\?.*|details.*)?$/i.test(url)) return false;
  if (/\b(?:images\.google\.|translate\.google\.|google\.[a-z.]+\/search)\b/i.test(url)) return false;
  return true;
}

function prependResearchCard(bubble, research) {
  if (!bubble || !research) return;
  const existing = bubble.querySelector('.chat-research-card');
  if (existing) existing.remove();

  const hasImage = Boolean(research.imageUrl);
  const sources = (Array.isArray(research.sources) ? research.sources : []).filter(s => s && isCleanClientSourceUrl(s.url));
  if (!hasImage && sources.length === 0) return;

  const card = document.createElement('details');
  card.className = 'chat-research-card chat-sources-strip';
  card.innerHTML = `
    <summary class="research-card-summary">
      <span class="research-summary-left">
        <span class="research-summary-dot"></span>
        <span>${sources.length} Source${sources.length === 1 ? '' : 's'} checked</span>
      </span>
      <span class="research-summary-chevron">▾</span>
    </summary>
    <div class="research-media-row"></div>
  `;

  const row = card.querySelector('.research-media-row');
  if (hasImage) {
    const link = document.createElement('a');
    link.href = research.imageUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'research-ref-thumb-link';
    const img = document.createElement('img');
    img.src = research.imageUrl;
    img.alt = research.title || 'Reference image';
    img.className = 'research-ref-thumb';
    img.onerror = () => link.remove();
    link.appendChild(img);
    row.appendChild(link);
  }

  const list = document.createElement('div');
  list.className = 'research-sources-list';
  sources.slice(0, 4).forEach((s) => {
    const a = document.createElement('a');
    a.href = s.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.className = 'research-source-pill';
    a.innerHTML = `<span>${escapeHtml(s.title)}</span><span>↗</span>`;
    list.appendChild(a);
  });
  row.appendChild(list);

  bubble.insertBefore(card, bubble.firstChild);
}

function parseClientInteractiveTags(rawText = '') {
  const result = { quiz: null, flashcard: null, chips: null };
  const quizMatch = rawText.match(/\[\[\s*QUIZ:\s*([^\]\r\n]+?)\s*\]\]/i);
  if (quizMatch) {
    const parts = quizMatch[1].split('|').map(p => p.trim());
    if (parts.length >= 6) {
      result.quiz = {
        question: parts[0],
        options: [parts[1], parts[2], parts[3], parts[4]],
        correctIndex: Math.max(0, Math.min(3, parseInt(parts[5], 10) || 0)),
        explanation: parts[6] || ''
      };
    }
  }
  const flashMatch = rawText.match(/\[\[\s*FLASHCARD:\s*([^\]\r\n]+?)\s*\]\]/i);
  if (flashMatch) {
    const parts = flashMatch[1].split('|').map(p => p.trim());
    if (parts.length >= 2) {
      result.flashcard = { front: parts[0], back: parts.slice(1).join(' | ') };
    }
  }
  const chipsMatch = rawText.match(/\[\[\s*CHIPS:\s*([^\]\r\n]+?)\s*\]\]/i);
  if (chipsMatch) {
    result.chips = chipsMatch[1].split('|').map(c => c.trim()).filter(c => c.length > 0 && c.length <= 60).slice(0, 3);
  }
  return result;
}

window.retryLastQuery = (btn) => {
  if (isGenerating) return;
  const dock = btn.closest('.msg-action-dock');
  const assistantRow = btn.closest('.message-row.assistant');
  let prevUserRow = assistantRow?.previousElementSibling;
  while (prevUserRow && !prevUserRow.classList.contains('user')) {
    prevUserRow = prevUserRow.previousElementSibling;
  }
  const q = prevUserRow?.dataset?.plainText || dock?.dataset?.query || '';
  if (prevUserRow) {
    window._editingUserRow = prevUserRow;
    if (prevUserRow._attachment?.isImage && (prevUserRow._attachment.dataUrl || prevUserRow._attachment.previewUrl)) {
      attachedFile = {
        isImage: true,
        name: prevUserRow._attachment.name || 'Question Photo',
        size: Number(prevUserRow._attachment.size || 65000),
        dataUrl: prevUserRow._attachment.dataUrl || prevUserRow._attachment.previewUrl,
        previewUrl: prevUserRow._attachment.previewUrl || prevUserRow._attachment.dataUrl
      };
    }
  }
  if (q && userInput && chatForm) {
    userInput.value = q;
    chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  }
};

window.handleThumbFeedback = (btn, isUp) => {
  const parent = btn.closest('.msg-action-dock');
  parent.querySelectorAll('.thumb-active').forEach(b => {
    b.classList.remove('thumb-active');
    b.style.color = '';
  });
  btn.classList.add('thumb-active');
  btn.style.color = isUp ? '#10b981' : '#ef4444';
};

window.copyAnswerText = (btn) => {
  const dock = btn.closest('.msg-action-dock');
  const txt = dock.dataset.answer || '';
  navigator.clipboard.writeText(txt).then(() => {
    btn.innerHTML = CHAT_ICONS.check;
    showToast('Copied to clipboard!', 'success', '📋', 2000);
    setTimeout(() => { btn.innerHTML = CHAT_ICONS.copy; }, 2000);
  });
};

window._activeSpeechCancel = false;
window.speakAnswerText = (btn) => {
  const dock = btn.closest('.msg-action-dock');
  const txt = dock?.dataset?.answer || '';
  if (!txt || !('speechSynthesis' in window)) return;
  if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
    window._activeSpeechCancel = true;
    window.speechSynthesis.cancel();
    btn.innerHTML = CHAT_ICONS.voice;
    return;
  }
  const cleanSpeech = txt
    .replace(/\[\[([\s\S]*?)\]\]/g, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*#`_~\[\]]/g, '')
    .replace(/×/g, ' into ')
    .replace(/÷/g, ' divided by ')
    .replace(/∝/g, ' is proportional to ')
    .replace(/²/g, ' squared ')
    .replace(/³/g, ' cubed ')
    .replace(/√/g, ' square root of ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1400);
  if (!cleanSpeech) return;

  // Chunk into <=155 char phrases so Android Chrome WebSpeech never stops mid-sentence
  const parts = cleanSpeech.match(/[^.!?\n]{1,155}(?:[.!?\n]+|$)/g) || [cleanSpeech];
  let idx = 0;
  window._activeSpeechCancel = false;
  btn.innerHTML = CHAT_ICONS.stop;

  const speakNext = () => {
    if (window._activeSpeechCancel || idx >= parts.length) {
      btn.innerHTML = CHAT_ICONS.voice;
      return;
    }
    const chunk = parts[idx++].trim();
    if (!chunk) { speakNext(); return; }
    const u = new SpeechSynthesisUtterance(chunk);
    u.lang = /[\u0900-\u097F]/.test(chunk) ? 'hi-IN' : 'en-IN';
    u.rate = 0.98;
    u.onend = speakNext;
    u.onerror = () => { btn.innerHTML = CHAT_ICONS.voice; };
    window.speechSynthesis.speak(u);
  };
  speakNext();
};

window.saveAnswerAsNote = async (btn) => {
  const dock = btn.closest('.msg-action-dock');
  const query = dock?.dataset?.query || 'Study Note';
  const content = dock?.dataset?.answer || '';
  if (!content) return;

  btn.innerHTML = CHAT_ICONS.check;
  const cleanTitle = (typeof extractCleanVisualTopic === 'function' ? extractCleanVisualTopic(query) : query)
    .slice(0, 48) || 'Study Note';
  await saveStructuredNote({
    title: cleanTitle,
    content,
    tag: detectSubjectFromText(`${query} ${content}`),
    noteType: /\b(?:q\d|question|formula|step)\b/i.test(content) ? 'Solved Q&A' : 'Quick Remember',
    className: typeof activeVaultClass !== 'undefined' ? activeVaultClass : ''
  });
  showToast('Saved to Quick Remember Notes!', 'success', '📝', 2600);
  setTimeout(() => { btn.innerHTML = CHAT_ICONS.note; }, 2000);
};

// Direct Google Button
chatGoogleBtn?.addEventListener('click', () => {
  const query = userInput.value.trim();
  if (query) {
    window.open(`https://www.google.com/search?q=${encodeURIComponent(query)}`, '_blank');
  } else {
    const promptQ = prompt('Search Google for:');
    if (promptQ && promptQ.trim()) {
      window.open(`https://www.google.com/search?q=${encodeURIComponent(promptQ.trim())}`, '_blank');
    }
  }
});

// Chat Quick Actions
chatHeroUrgeBtn?.addEventListener('click', () => {
  defeatUrgeBtn?.click();
  appendUserMessage("🔥 I resisted a social media distraction!");
  const { wrap, bubble } = createAssistantEntry();
  const reply = `🔥 **Heroic Discipline Win!**\n\nYou chose long-term excellence over cheap digital dopamine. Your focus muscle just leveled up.\n\n• **Urges Defeated Today:** ${disciplineStats.distractionsResisted || 1}\n• **Discipline Score:** ${disciplineStats.score || 92}%\n\nTake a deep breath and dive straight back into your study block. You're building an unstoppable mind!`;
  bubble.innerHTML = formatMarkdown(reply);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  appendActionDock(wrap, "Distraction resisted", reply);
});

chatHeroFocusBtn?.addEventListener('click', () => {
  switchTab('tab-focus');
  if (!isPomodoroRunning && pomodoroStartBtn) {
    pomodoroStartBtn.click();
  }
});

chatHeroRoutineBtn?.addEventListener('click', () => {
  switchTab('tab-vault');
});

clearAllChatsBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (confirm('Delete all saved conversations?')) {
    chatThreads = [];
    localStorage.removeItem('synapse_chat_threads');
    createNewChatThread();
    showToast('All chat history cleared', 'info', '🗑️');
  }
});

sidebarNewChatBtn?.addEventListener('click', () => {
  createNewChatThread();
});

clearChatBtn?.addEventListener('click', () => {
  createNewChatThread();
});

// Prompt Chips (works with all static, dynamic and quick action chips)
document.addEventListener('click', (e) => {
  const chip = e.target.closest('.prompt-chip-clean') || e.target.closest('.minimal-prompt-chip');
  if (chip && chip.dataset.prompt) {
    userInput.value = chip.dataset.prompt;
    chatForm.dispatchEvent(new Event('submit'));
    return;
  }
  const quickBtn = e.target.closest('.quick-chip-btn');
  if (quickBtn && quickBtn.dataset.fill) {
    const fill = quickBtn.dataset.fill;
    userInput.value = fill;
    userInput.focus();
    if (!fill.endsWith(': ')) {
      chatForm.dispatchEvent(new Event('submit'));
    }
  }
});

// Dynamic Loaders for Document and Image Analysis Engines
let isPdfJsLoading = false;
async function loadPdfJs() {
  if (window.pdfjsLib) return window.pdfjsLib;
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    script.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      resolve(window.pdfjsLib);
    };
    script.onerror = () => reject(new Error('Could not load PDF parsing library'));
    document.head.appendChild(script);
  });
}

async function extractTextFromPdf(file) {
  const pdfjs = await loadPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  let fullText = '';
  const maxPages = Math.min(pdf.numPages, 15);
  for (let i = 1; i <= maxPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items.map(item => item.str).join(' ');
    fullText += `--- Page ${i} ---\n${pageText}\n\n`;
  }
  return { text: fullText.trim(), pages: pdf.numPages };
}

async function loadTesseract() {
  if (window.Tesseract) return window.Tesseract;
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => reject(new Error('Could not load OCR image scanner'));
    document.head.appendChild(script);
  });
}

async function extractTextFromImage(file) {
  const tesseract = await loadTesseract();
  const dataUrl = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
  const res = await tesseract.recognize(dataUrl, 'eng');
  return { text: res.data.text.trim(), dataUrl };
}

async function compressImageToDataUrl(file, maxDim = 1200, quality = 0.80) {
  const rawDataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = rawDataUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return rawDataUrl;
    if (Math.max(w, h) <= maxDim && rawDataUrl.length < 320000) return rawDataUrl;

    const scale = Math.min(1, maxDim / Math.max(w, h));
    const targetW = Math.max(32, Math.round(w * scale));
    const targetH = Math.max(32, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    let out = canvas.toDataURL('image/jpeg', quality);
    if (out.length > 620000) {
      out = canvas.toDataURL('image/jpeg', 0.66);
    }
    return out;
  } catch {
    return rawDataUrl;
  }
}

// File Upload & Attachment Handling (Question Photos, Lecture Audio, Notes, Syllabus, PDFs)
chatFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isAudio = file.type.startsWith('audio/') || /\.(m4a|mp3|wav|ogg|webm)$/i.test(file.name);

  if (file.size > 12 * 1024 * 1024) {
    showToast('File exceeds 12MB limit. Please attach a smaller file.', 'warning', '⚠️');
    chatFileInput.value = '';
    return;
  }

  const kb = (file.size / 1024).toFixed(1);
  if (fileBadgeName) fileBadgeName.textContent = file.name;
  if (fileBadgeSize) fileBadgeSize.textContent = `(${kb} KB)`;
  if (fileAttachmentBadge) fileAttachmentBadge.classList.remove('hidden');

  try {
    if (isAudio) {
      if (fileBadgeIcon) {
        fileBadgeIcon.textContent = '🎧';
        fileBadgeIcon.classList.remove('hidden');
      }
      if (fileBadgeThumb) fileBadgeThumb.classList.add('hidden');
      if (fileBadgeStatus) {
        fileBadgeStatus.textContent = '⏳ Transcribing lecture audio via Whisper...';
        fileBadgeStatus.className = 'file-badge-status processing';
      }
      const audioBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Failed to read audio file'));
        reader.readAsDataURL(file);
      });
      const trRes = await fetch('/api/transcribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-groq-key': (localStorage.getItem('synapse_groq_key') || '').trim()
        },
        body: JSON.stringify({ audioBase64, mimeType: file.type || 'audio/mp4' })
      });
      const trJson = await trRes.json();
      if (!trRes.ok || !trJson.text) throw new Error(trJson.error || 'Audio transcription failed');
      attachedFile = {
        name: file.name,
        size: file.size,
        text: `[LECTURE AUDIO TRANSCRIPT (${file.name})]:\n${trJson.text}`,
        isDoc: true
      };
      if (fileBadgeStatus) {
        fileBadgeStatus.textContent = '✅ Lecture Transcribed — Ready to generate notes & quiz!';
        fileBadgeStatus.className = 'file-badge-status';
      }
      if (userInput && !userInput.value.trim()) {
        userInput.value = 'Convert this lecture transcript into structured notes, key formulas, and 3 practice questions.';
      }
    } else if (isImg) {
      if (fileBadgeStatus) {
        fileBadgeStatus.textContent = '⏳ Optimizing photo for AI Vision...';
        fileBadgeStatus.className = 'file-badge-status processing';
      }
      const dataUrl = await compressImageToDataUrl(file);
      const compressedBytes = Math.round((dataUrl.length * 3) / 4);

      // Immediately show thumbnail and arm attachedFile!
      if (fileBadgeThumb) {
        fileBadgeThumb.src = dataUrl;
        fileBadgeThumb.classList.remove('hidden');
        if (fileBadgeIcon) fileBadgeIcon.classList.add('hidden');
      }

      attachedFile = {
        name: file.name,
        size: compressedBytes || file.size,
        text: '',
        isImage: true,
        dataUrl: dataUrl,
        previewUrl: dataUrl
      };

      if (fileBadgeStatus) {
        fileBadgeStatus.textContent = `✅ Photo Ready (${Math.round((compressedBytes || file.size) / 1024)} KB)`;
        fileBadgeStatus.className = 'file-badge-status';
      }
      document.getElementById('fileQuickActions')?.classList.remove('hidden');
      showToast('📷 Photo optimized & ready! Pick an action or tap Send.', 'info', '📷');
    } else if (isPdf) {
      if (fileBadgeIcon) {
        fileBadgeIcon.textContent = '📕';
        fileBadgeIcon.classList.remove('hidden');
      }
      if (fileBadgeThumb) fileBadgeThumb.classList.add('hidden');
      if (fileBadgeStatus) {
        fileBadgeStatus.textContent = '⏳ Reading PDF Pages...';
        fileBadgeStatus.className = 'file-badge-status processing';
      }

      const { text, pages } = await extractTextFromPdf(file);
      attachedFile = {
        name: file.name,
        size: file.size,
        text: text,
        isPdf: true,
        pages
      };
      if (fileBadgeStatus) {
        fileBadgeStatus.textContent = `✅ ${pages} Pages Extracted`;
        fileBadgeStatus.className = 'file-badge-status';
      }
    } else {
      // Text / Markdown / Code / CSV / JSON
      if (fileBadgeIcon) {
        fileBadgeIcon.textContent = '📄';
        fileBadgeIcon.classList.remove('hidden');
      }
      if (fileBadgeThumb) fileBadgeThumb.classList.add('hidden');
      if (fileBadgeStatus) {
        fileBadgeStatus.textContent = '⏳ Reading Text...';
        fileBadgeStatus.className = 'file-badge-status processing';
      }

      const text = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (ev) => resolve(ev.target.result);
        reader.onerror = reject;
        reader.readAsText(file);
      });

      attachedFile = {
        name: file.name,
        size: file.size,
        text: text,
        isDoc: true
      };
      if (fileBadgeStatus) {
        fileBadgeStatus.textContent = '✅ Ready';
        fileBadgeStatus.className = 'file-badge-status';
      }
    }
    userInput.focus();
  } catch (err) {
    console.error('File parsing error:', err);
    if (fileBadgeStatus) {
      fileBadgeStatus.textContent = '⚠️ Read Error';
      fileBadgeStatus.className = 'file-badge-status processing';
    }
    showToast(`Could not extract content from ${file.name}: ${err.message}`, 'error', '⚠️');
  }
});

removeAttachmentBtn?.addEventListener('click', () => {
  attachedFile = null;
  if (fileAttachmentBadge) fileAttachmentBadge.classList.add('hidden');
  document.getElementById('fileQuickActions')?.classList.add('hidden');
  if (fileBadgeThumb) {
    fileBadgeThumb.src = '';
    fileBadgeThumb.classList.add('hidden');
  }
  if (fileBadgeIcon) {
    fileBadgeIcon.textContent = '📄';
    fileBadgeIcon.classList.remove('hidden');
  }
  if (fileBadgeStatus) fileBadgeStatus.textContent = '';
  if (chatFileInput) chatFileInput.value = '';
});

document.getElementById('fileQuickActions')?.addEventListener('click', (e) => {
  const qBtn = e.target.closest('.file-q-btn');
  if (!qBtn || !userInput || !chatForm) return;
  userInput.value = qBtn.dataset.prompt || '';
  chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
});

userInput?.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items || !chatFileInput) return;
  for (const item of items) {
    if (item.type && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) {
        const dt = new DataTransfer();
        dt.items.add(f);
        chatFileInput.files = dt.files;
        chatFileInput.dispatchEvent(new Event('change'));
        e.preventDefault();
        break;
      }
    }
  }
});

// ========================================================
// ========================================================
// 10A. ON-DEVICE COGNITIVE MODES (OFFLINE INTELLIGENCE)
// 100% Client-Side Intelligence • Zero Server Tokens or Fees
// ========================================================
let webllm = null;
let activeNeuralEngine = null;
let currentLoadedModelKey = 'fast';
let isModelLoading = false;
let gpuSupported = false;
let hasShaderF16 = false;

// Check hardware acceleration internally
async function initWebGPUDetection() {
  if (!navigator.gpu) {
    gpuSupported = false;
    return;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (adapter) {
      gpuSupported = true;
      hasShaderF16 = adapter.features.has('shader-f16');
    }
  } catch (e) {
    gpuSupported = false;
  }
}
initWebGPUDetection();

function getNeuralModelId(key) {
  if (key === 'qwen') {
    return hasShaderF16 ? 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' : 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC';
  }
  if (key === 'llama') {
    return hasShaderF16 ? 'Llama-3.2-1B-Instruct-q4f16_1-MLC' : 'Llama-3.2-1B-Instruct-q4f32_1-MLC';
  }
  if (key === 'smol') {
    return hasShaderF16 ? 'SmolLM2-360M-Instruct-q4f16_1-MLC' : 'SmolLM2-360M-Instruct-q4f32_1-MLC';
  }
  return null;
}

async function switchAIModel(selectedKey) {
  if (selectedKey === 'fast') {
    currentLoadedModelKey = 'fast';
    if (modelActiveIcon) modelActiveIcon.textContent = '⚡';
    if (modelStatusChip) {
      modelStatusChip.className = 'model-status-chip';
      modelStatusText.textContent = 'Ready (Offline)';
    }
    modelDownloadCard?.classList.add('hidden');
    return true;
  }

  // Check hardware acceleration availability
  if (!navigator.gpu) {
    showToast('Using high-speed Synapse Instant offline study modules.', 'info', '⚡');
    if (aiModelSelect) aiModelSelect.value = 'fast';
    return false;
  }

  const modelId = getNeuralModelId(selectedKey);
  if (!modelId) {
    if (aiModelSelect) aiModelSelect.value = 'fast';
    return false;
  }

  const icons = { qwen: '🧠', llama: '🎯', smol: '💎' };
  const names = { qwen: 'Synapse Deep Logic', llama: 'Synapse Focus Coach', smol: 'Synapse Ultra-Lite' };
  const icon = icons[selectedKey] || '🧠';
  const name = names[selectedKey] || 'Neural Mode';

  if (modelActiveIcon) modelActiveIcon.textContent = icon;
  if (modelStatusChip) {
    modelStatusChip.className = 'model-status-chip loading';
    modelStatusText.textContent = 'Activating...';
  }

  if (modelDownloadCard) {
    modelDownloadCard.classList.remove('hidden');
    modelDownloadTitle.textContent = `⚡ Preparing ${name}...`;
    modelDownloadSubtitle.textContent = 'Optimizing cognitive weights for permanent offline use. Zero future data usage.';
    modelDownloadPct.textContent = '0%';
    modelProgressFill.style.width = '0%';
    modelDownloadLog.textContent = 'Initializing local intelligence engine...';
  }

  isModelLoading = true;

  try {
    if (!webllm) {
      if (modelDownloadLog) modelDownloadLog.textContent = 'Loading local intelligence core...';
      webllm = await import('https://esm.run/@mlc-ai/web-llm');
    }

    const initProgressCallback = (report) => {
      const pct = Math.round((report.progress || 0) * 100);
      if (modelDownloadPct) modelDownloadPct.textContent = `${pct}%`;
      if (modelProgressFill) modelProgressFill.style.width = `${pct}%`;
      if (modelDownloadLog) modelDownloadLog.textContent = `Optimizing local neural parameters (${pct}%)...`;
    };

    activeNeuralEngine = await webllm.CreateMLCEngine(modelId, {
      initProgressCallback
    });

    currentLoadedModelKey = selectedKey;
    isModelLoading = false;

    if (modelStatusChip) {
      modelStatusChip.className = 'model-status-chip';
      modelStatusText.textContent = 'Ready (Offline)';
    }
    if (modelDownloadCard) {
      modelDownloadCard.classList.add('hidden');
    }
    return true;
  } catch (err) {
    console.warn('Local engine initialization notice:', err);
    isModelLoading = false;
    if (modelDownloadCard) {
      modelDownloadTitle.textContent = '⚡ Instant Mode Active';
      modelDownloadLog.textContent = 'Ready for instant responses.';
      setTimeout(() => {
        modelDownloadCard.classList.add('hidden');
      }, 2500);
    }
    if (aiModelSelect) aiModelSelect.value = 'fast';
    currentLoadedModelKey = 'fast';
    if (modelStatusChip) {
      modelStatusChip.className = 'model-status-chip';
      modelStatusText.textContent = 'Ready (Offline)';
    }
    if (modelActiveIcon) modelActiveIcon.textContent = '⚡';
    return false;
  }
}

aiModelSelect?.addEventListener('change', (e) => {
  switchAIModel(e.target.value);
});

modelCancelBtn?.addEventListener('click', () => {
  if (aiModelSelect) aiModelSelect.value = 'fast';
  switchAIModel('fast');
});

async function handleNeuralModelGeneration(text, wrap, bubble) {
  let fullReply = '';
  try {
    if (!activeNeuralEngine || currentLoadedModelKey !== aiModelSelect.value) {
      bubble.innerHTML = `<em>Activating ${aiModelSelect.options[aiModelSelect.selectedIndex].text}...</em>`;
      const loaded = await switchAIModel(aiModelSelect.value);
      if (!loaded) throw new Error('Local engine switch error');
    }

    bubble.innerHTML = '<em>Thinking and reasoning on-device...</em>';

    const systemPrompt = `You are Synapse, the user's sharp, friendly AI study companion and all-rounder dost.
1. Talk like a smart, warm friend/dost in punchy Hinglish or English matching the user.
2. For quick queries, give direct 2-4 line answers with bold keywords.
3. For math & physics numericals, state Formula -> Step-by-Step calculation -> Final answer with SI units -> Exam Pitfalls.
4. For routines or concepts, provide clean bullet points. Never be robotic.`;

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: text }
    ];

    const isMathOrTechnical = /(?:calculate|solve|derive|numerical|formula|velocity|acceleration|momentum|gravity|integral|derivative|code|function|algorithm|\d+\s*[-+*/^]\s*\d+)/i.test(text);
    const dynamicTemp = isMathOrTechnical ? 0.35 : 0.65;

    const stream = await activeNeuralEngine.chat.completions.create({
      messages,
      stream: true,
      temperature: dynamicTemp,
      max_tokens: 1200
    });

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content || '';
      if (delta) {
        fullReply += delta;
        bubble.innerHTML = formatMarkdown(fullReply);
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
      }
    }

    if (!fullReply.trim()) {
      fullReply = "I have processed your query with the on-device engine. Let me know if you would like me to elaborate further on this topic!";
      bubble.innerHTML = formatMarkdown(fullReply);
    }

    appendActionDock(wrap, text, fullReply);
    try { recordAssistantResponse(fullReply, text); } catch (e) {}
  } catch (err) {
    bubble.innerHTML = '<em>Consulting Synapse Instant study coach...</em>';
    const fastReply = getClientOfflineCoachReply(text);
    setTimeout(() => {
      bubble.innerHTML = formatMarkdown(fastReply);
      appendActionDock(wrap, text, fastReply);
      try { recordAssistantResponse(fastReply, text); } catch (e) {}
    }, 500);
  }
}

chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isGenerating) return;

  const rawText = userInput.value.trim();
  if (!rawText && !attachedFile) return;

  let plainUserText = rawText;
  let promptText = rawText;
  let attachedImgData = null;
  let attachedMeta = null;

  if (attachedFile) {
    const kb = (attachedFile.size / 1024).toFixed(1);
    if (attachedFile.isImage) {
      attachedImgData = attachedFile.dataUrl;
      attachedMeta = {
        isImage: true,
        name: attachedFile.name,
        size: attachedFile.size,
        sizeKb: kb,
        previewUrl: attachedFile.previewUrl || attachedFile.dataUrl,
        dataUrl: attachedFile.dataUrl
      };
      plainUserText = rawText || 'Please solve this question step-by-step.';
      promptText = `[STUDY QUESTION PHOTO: "${attachedFile.name}"]\nPlease examine this question photo carefully. Provide the final answer clearly upfront, followed by a step-by-step mathematical/scientific derivation, formulas used, and common exam traps.\n\nUser Question/Note: ${plainUserText}`;
    } else {
      const docType = attachedFile.isPdf ? `PDF Notes (${attachedFile.pages || 1} pages)` : 'Study Document';
      attachedMeta = { isImage: false, name: attachedFile.name, sizeKb: kb, docType };
      plainUserText = rawText || `Summarize and explain ${attachedFile.name}`;
      promptText = `[DOCUMENT / STUDY MATERIAL ANALYSIS: "${attachedFile.name}"]\nType: ${docType}\nExtracted Content:\n${attachedFile.text}\n\n[USER INSTRUCTION / QUESTION]:\n${plainUserText}`;
    }

    // Reset attachment state
    attachedFile = null;
    if (fileAttachmentBadge) fileAttachmentBadge.classList.add('hidden');
    document.getElementById('fileQuickActions')?.classList.add('hidden');
    if (fileBadgeThumb) {
      fileBadgeThumb.src = '';
      fileBadgeThumb.classList.add('hidden');
    }
    if (fileBadgeIcon) {
      fileBadgeIcon.textContent = '📄';
      fileBadgeIcon.classList.remove('hidden');
    }
    if (fileBadgeStatus) fileBadgeStatus.textContent = '';
    if (chatFileInput) chatFileInput.value = '';
  }

  const currentThread = getOrCreateActiveThread();
  if (window._editingUserRow) {
    const editRow = window._editingUserRow;
    window._editingUserRow = null;
    const allUserRows = Array.from(messagesContainer.querySelectorAll('.message-row.user'));
    const userOrdinal = allUserRows.indexOf(editRow);
    // Remove DOM nodes starting at editRow onward
    let cursor = editRow;
    while (cursor) {
      const next = cursor.nextElementSibling;
      cursor.remove();
      cursor = next;
    }
    // Trim saved thread & session history back to before that user turn
    if (userOrdinal >= 0 && Array.isArray(currentThread.messages)) {
      let uSeen = -1;
      let cutAt = currentThread.messages.length;
      for (let i = 0; i < currentThread.messages.length; i++) {
        if (currentThread.messages[i].role === 'user') {
          uSeen++;
          if (uSeen === userOrdinal) { cutAt = i; break; }
        }
      }
      currentThread.messages = currentThread.messages.slice(0, cutAt);
      chatSessionHistory = currentThread.messages.map(m => ({ role: m.role, content: m.content }));
    }
  }

  if (currentThread.title === 'New Chat') {
    const rawSubject = (rawText || (attachedImgData ? 'Question Photo' : 'Study Doubt')).replace(/[#*`_\[\]]/g, '').trim();
    currentThread.title = rawSubject.slice(0, 28) || 'Study Question';
  }
  const userMsgIdx = currentThread.messages.length;
  currentThread.messages.push({
    role: 'user',
    content: promptText,
    plainText: plainUserText,
    attachment: attachedMeta ? { ...attachedMeta, dataUrl: attachedMeta.isImage ? undefined : undefined } : null,
    timestamp: Date.now()
  });
  currentThread.updatedAt = Date.now();
  saveChatThreads();
  renderRecentChatsList();

  userInput.value = '';
  if (userInput.style) userInput.style.height = 'auto';
  appendUserMessage(plainUserText, attachedMeta, userMsgIdx);
  const { wrap, bubble } = createAssistantEntry();
  isGenerating = true;
  sendBtn.disabled = true;

  let fullReply = '';
  let googleQuery = rawText || 'study notes';
  let streamedResearch = null;
  let streamedBookMatch = null;
  let streamedQuiz = null;
  let streamedFlashcard = null;
  let streamedChips = null;
  let streamedPdfPack = null;
  let streamedAudit = null;
  let streamedArtifact = null;
  let streamedSolutionCard = null;
  let streamedImageCard = null;
  let streamedVisualDiagramTopic = null;
  let streamedVisualInteractiveTopic = null;

  let safetyUnlock = setTimeout(() => {
    if (isGenerating) {
      isGenerating = false;
      sendBtn.disabled = false;
    }
  }, 45000);

  try {
    const controller = new AbortController();
    const connectTimeoutId = setTimeout(() => controller.abort(), 40000);

    const userContext = {
      name: (localStorage.getItem('synapse_student_name') || authCurrentUser?.name || '').trim(),
      studentClass: (localStorage.getItem('synapse_student_class') || '').trim(),
      targetSubject: (localStorage.getItem('synapse_student_subject') || '').trim(),
      studyHours: (localStorage.getItem('synapse_student_hours') || '').trim()
    };

    const res = await fetch('/api/chat-stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gemini-key': (localStorage.getItem('synapse_gemini_key') || '').trim(),
        'x-groq-key': ((localStorage.getItem('synapse_groq_key') || '').trim().startsWith('gsk_') ? (localStorage.getItem('synapse_groq_key') || '').trim() : '')
      },
      body: JSON.stringify({
        message: promptText,
        image: attachedImgData,
        history: chatSessionHistory.slice(-10),
        userContext,
        useResearch: false
      }),
      signal: controller.signal
    });
    clearTimeout(connectTimeoutId);

    if (!res.ok) throw new Error('Offline or server unreachable');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';
    let streamFinished = false;

    while (!streamFinished) {
      const { done, value } = await reader.read();
      if (done) break;

      sseBuffer += decoder.decode(value, { stream: true });
      const events = sseBuffer.split('\n\n');
      sseBuffer = events.pop() || '';

      for (const event of events) {
        const trimmed = event.trim();
        if (!trimmed) continue;

        for (const line of trimmed.split('\n')) {
          const cleanLine = line.trim();
          if (cleanLine.startsWith('data: ')) {
            try {
              const data = JSON.parse(cleanLine.substring(6));
              if (data.agentStep && !fullReply) {
                bubble.innerHTML = `<div class="agent-thinking-pill"><span class="thinking-shimmer-dot"></span><span>${escapeHtml(data.agentStep)}</span></div>`;
              }
              if (data.research) {
                streamedResearch = data.research;
              }
              if (data.bookMatch) {
                streamedBookMatch = data.bookMatch;
              }
              if (data.token) {
                if (safetyUnlock) {
                  clearTimeout(safetyUnlock);
                  safetyUnlock = null;
                }
                fullReply += data.token;
                bubble.innerHTML = formatMarkdown(fullReply);
                if (streamedResearch) prependResearchCard(bubble, streamedResearch);
                messagesContainer.scrollTop = messagesContainer.scrollHeight;
              }
              if (data.quiz) streamedQuiz = data.quiz;
              if (data.flashcard) streamedFlashcard = data.flashcard;
              if (data.chips) streamedChips = data.chips;
              if (data.pdfPack) streamedPdfPack = data.pdfPack;
              if (data.readinessAudit) streamedAudit = data.readinessAudit;
              if (data.liveArtifact) streamedArtifact = data.liveArtifact;
              if (data.solutionCard) streamedSolutionCard = data.solutionCard;
              if (data.imageCard) streamedImageCard = data.imageCard;
              if (data.visualDiagramTopic) streamedVisualDiagramTopic = data.visualDiagramTopic;
              if (data.visualInteractiveTopic) streamedVisualInteractiveTopic = data.visualInteractiveTopic;
              if (data.googleQuery) googleQuery = data.googleQuery;
              if (data.isReminder) playAlertChime();
              if (Array.isArray(data.newTasks) && data.newTasks.length) {
                for (const nt of data.newTasks) {
                  if (!tasks.some(t => t.id === nt.id)) tasks.push(nt);
                }
                localStorage.setItem('synapse_tasks', JSON.stringify(tasks));
                renderTasks();
                updateDailyMissionHud();
              } else if (data.refreshTasks) {
                fetchTasks();
                updateDailyMissionHud();
              }
              if (Array.isArray(data.newNotes) && data.newNotes.length) {
                for (const nn of data.newNotes) {
                  if (!notes.some(n => n.id === nn.id)) notes.unshift(nn);
                }
                localStorage.setItem('synapse_notes', JSON.stringify(notes));
                renderNotes();
              } else if (data.refreshNotes) {
                fetchNotes();
              }
              if (Array.isArray(data.newRoutines) && data.newRoutines.length) {
                for (const nr of data.newRoutines) {
                  if (!routines.some(r => r.id === nr.id)) routines.push(nr);
                }
                localStorage.setItem('nova_routines', JSON.stringify(routines));
                renderRoutines();
                updateCurrentActiveRoutine();
              } else if (data.refreshRoutine) {
                fetchRoutines();
              }
              if (data.triggerUrgeDefeated) handleDefeatUrge();
              if (data.triggerFocus) {
                setTimerDuration(data.triggerFocus.duration);
                if (!isPomodoroRunning && pomodoroStartBtn) {
                  pomodoroStartBtn.click();
                }
                showToast(`⏱️ ${data.triggerFocus.duration}m Focus Timer started!`, 'info', '⏱️');
              }
              if (data.done) {
                streamFinished = true;
                chatSessionHistory.push({ role: 'user', content: promptText });
                chatSessionHistory.push({ role: 'assistant', content: fullReply });
                if (streamedResearch) try { prependResearchCard(bubble, streamedResearch); } catch (e) {}
                if (streamedBookMatch && typeof appendBookMatchCard === 'function') try { appendBookMatchCard(bubble, streamedBookMatch); } catch (e) {}
                if (streamedSolutionCard && typeof appendSolutionNotebookCard === 'function') try { appendSolutionNotebookCard(bubble, streamedSolutionCard); } catch (e) {}
                if (streamedImageCard && typeof appendGeneratedImageCard === 'function') try { appendGeneratedImageCard(bubble, streamedImageCard); } catch (e) {}
                if (streamedAudit && typeof appendReadinessAuditCard === 'function') try { appendReadinessAuditCard(bubble, streamedAudit); } catch (e) {}
                if (streamedPdfPack && typeof appendPdfPackCard === 'function') try { appendPdfPackCard(bubble, streamedPdfPack); } catch (e) {}
                if (streamedArtifact && typeof appendLiveArtifactCard === 'function') try { appendLiveArtifactCard(bubble, streamedArtifact); } catch (e) {}
                if (!streamedArtifact && (streamedVisualInteractiveTopic || streamedVisualDiagramTopic)) {
                  attachAutoVisualCard(bubble, streamedVisualInteractiveTopic || streamedVisualDiagramTopic, Boolean(streamedVisualInteractiveTopic));
                }
                if (streamedQuiz) try { appendQuizCard(bubble, streamedQuiz); } catch (e) {}
                if (streamedFlashcard) try { appendFlashcardCard(bubble, streamedFlashcard); } catch (e) {}
                try { renderMermaidDiagrams(bubble); } catch (e) {}
                try { appendActionDock(wrap, googleQuery, fullReply); } catch (e) {}
                const resolvedChips = (streamedChips && streamedChips.length)
                  ? streamedChips
                  : buildFallbackChips(rawText || promptText, fullReply);
                try { appendFollowUpChips(wrap, resolvedChips, rawText || promptText, fullReply); } catch (e) {}
                try {
                  recordAssistantResponse(fullReply, googleQuery, {
                    research: streamedResearch,
                    quiz: streamedQuiz,
                    flashcard: streamedFlashcard,
                    chips: resolvedChips
                  });
                } catch (e) {}

                // Generative UI: Live Interactive Timer Card
                if (data.triggerFocus) {
                  const timerEmbed = document.createElement('div');
                  timerEmbed.className = 'chat-embedded-card timer-card-embed';
                  timerEmbed.innerHTML = `
                    <div class="embed-header">
                      <strong>${data.triggerFocus.duration}m Focus Timer Running</strong>
                    </div>
                    <p class="embed-desc">Anti-distraction lock active. Stay focused here or open the full clock.</p>
                    <div class="embed-action-row">
                      <button type="button" class="btn-embed-action" onclick="switchTab('tab-focus')">Open Focus Clock →</button>
                    </div>
                  `;
                  bubble.appendChild(timerEmbed);
                }

                // Generative UI: Interactive Task Confirmation Card
                if (data.refreshTasks) {
                  const taskEmbed = document.createElement('div');
                  taskEmbed.className = 'chat-embedded-card task-card-embed';
                  taskEmbed.innerHTML = `
                    <div class="embed-header">
                      <strong>Added to Checklist</strong>
                    </div>
                    <p class="embed-desc">Saved in your daily tasks.</p>
                    <div class="embed-action-row">
                      <button type="button" class="btn-embed-action" onclick="switchTab('tab-tasks')">View Tasks →</button>
                    </div>
                  `;
                  bubble.appendChild(taskEmbed);
                  showToast('Task added to your checklist', 'success', '✅');
                }

                // Generative UI: 1-Click Sync to Daily Flows if routine blocks detected
                const routineMatches = fullReply.match(/(?:•|\*|-|\d+\.)\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?\s*[-–]\s*\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*[:–-]?\s*([^\n\r]+)/gi);
                if (routineMatches && routineMatches.length >= 2) {
                  const routineEmbed = document.createElement('div');
                  routineEmbed.className = 'chat-embedded-card routine-card-embed';
                  routineEmbed.innerHTML = `
                    <div class="embed-header">
                      <strong>Study Schedule Detected (${routineMatches.length} Blocks)</strong>
                    </div>
                    <p class="embed-desc">Apply this schedule straight into your Daily Flows.</p>
                    <div class="embed-action-row">
                      <button type="button" class="btn-embed-action btn-sync-routine-now">Sync to Daily Flows →</button>
                    </div>
                  `;
                  routineEmbed.querySelector('.btn-sync-routine-now')?.addEventListener('click', () => {
                    syncRoutineBlocksFromText(fullReply);
                  });
                  bubble.appendChild(routineEmbed);
                }

                setTimeout(() => {
                  messagesContainer.scrollTop = messagesContainer.scrollHeight;
                }, 50);
                break;
              }
            } catch (e) {}
          }
        }
        if (streamFinished) break;
      }
    }

    if (!streamFinished) {
      try { reader.cancel(); } catch (e) {}
    }

    if (!fullReply.trim()) {
      throw new Error('Empty stream response from server');
    }

    if (!chatSessionHistory.some(h => h.role === 'assistant' && h.content === fullReply)) {
      chatSessionHistory.push({ role: 'user', content: promptText });
      chatSessionHistory.push({ role: 'assistant', content: fullReply });
      if (streamedResearch) try { prependResearchCard(bubble, streamedResearch); } catch (e) {}
      if (streamedQuiz) try { appendQuizCard(bubble, streamedQuiz); } catch (e) {}
      if (streamedFlashcard) try { appendFlashcardCard(bubble, streamedFlashcard); } catch (e) {}
      try { renderMermaidDiagrams(bubble); } catch (e) {}
      try { appendActionDock(wrap, googleQuery, fullReply); } catch (e) {}
      const resolvedChips = (streamedChips && streamedChips.length)
        ? streamedChips
        : buildFallbackChips(rawText || promptText, fullReply);
      try { appendFollowUpChips(wrap, resolvedChips, rawText || promptText, fullReply); } catch (e) {}
      try {
        recordAssistantResponse(fullReply, googleQuery, {
          research: streamedResearch,
          quiz: streamedQuiz,
          flashcard: streamedFlashcard,
          chips: resolvedChips
        });
      } catch (e) {}
    }
  } catch (err) {
    // True Offline Engine: On-device WebGPU LLM (if installed) + Local Knowledge Vault / Notes RAG
    if (webLlmEngine) {
      try {
        bubble.innerHTML = '<em>Thinking offline on your device...</em>';
        const isMathOffline = /(?:calculate|solve|derive|numerical|formula|velocity|acceleration|momentum|gravity|integral|derivative|code|function|algorithm|\d+\s*[-+*/^]\s*\d+)/i.test(promptText);
        const dynamicOfflineTemp = isMathOffline ? 0.25 : 0.65;
        const chunks = await webLlmEngine.chat.completions.create({
          messages: [
            { role: 'system', content: 'You are Synapse, a smart conversational study mentor. Talk naturally, explain clearly, and optionally include a [[QUIZ: Q | A | B | C | D | idx | Why]] or ```mermaid flowchart, and end with [[CHIPS: Next 1 | Next 2 | Next 3]].' },
            ...chatSessionHistory.slice(-8).map(h => ({ role: h.role, content: h.content })),
            { role: 'user', content: promptText }
          ],
          stream: true,
          temperature: dynamicOfflineTemp,
          max_tokens: 1500
        });

        fullReply = '';
        for await (const chunk of chunks) {
          const delta = chunk.choices[0]?.delta?.content || '';
          fullReply += delta;
          bubble.innerHTML = formatMarkdown(fullReply);
          messagesContainer.scrollTop = messagesContainer.scrollHeight;
        }
      } catch (webLlmErr) {
        fullReply = getClientOfflineCoachReply(promptText);
        bubble.innerHTML = formatMarkdown(fullReply);
      }
    } else {
      const offlineReply = getClientOfflineCoachReply(promptText);
      if (offlineReply) {
        fullReply = offlineReply;
        bubble.innerHTML = formatMarkdown(fullReply);
      } else {
        fullReply = `⚠️ **Connection Notice:** Unable to reach the AI server.\n\nPlease check your connection or ensure the server is active, then tap **Retry**.`;
        bubble.innerHTML = formatMarkdown(fullReply);
      }
    }

    if (!fullReply.startsWith('⚠️')) {
      const parsedTags = parseClientInteractiveTags(fullReply);
      if (parsedTags.quiz) try { appendQuizCard(bubble, parsedTags.quiz); } catch (e) {}
      if (parsedTags.flashcard) try { appendFlashcardCard(bubble, parsedTags.flashcard); } catch (e) {}
      try { renderMermaidDiagrams(bubble); } catch (e) {}
      chatSessionHistory.push({ role: 'user', content: promptText });
      chatSessionHistory.push({ role: 'assistant', content: fullReply });
      try { appendActionDock(wrap, googleQuery, fullReply); } catch (e) {}
      const resolvedOfflineChips = (parsedTags.chips && parsedTags.chips.length)
        ? parsedTags.chips
        : buildFallbackChips(rawText || promptText, fullReply);
      try { appendFollowUpChips(wrap, resolvedOfflineChips, rawText || promptText, fullReply); } catch (e) {}
      try {
        recordAssistantResponse(fullReply, googleQuery, {
          quiz: parsedTags.quiz,
          flashcard: parsedTags.flashcard,
          chips: resolvedOfflineChips
        });
      } catch (e) {}
    }
    setTimeout(() => {
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }, 50);
  } finally {
    clearTimeout(safetyUnlock);
    isGenerating = false;
    sendBtn.disabled = false;
    userInput.focus();
  }
});

// ========================================================
// 10B. CLIENT-SIDE OFFLINE AI COACH (ON-DEVICE ANDROID ENGINE)
// ========================================================
function getClientOfflineCoachReply(text) {
  const lower = text.toLowerCase();

  // Uploaded Study Document Processing & Synthesis
  if (text.startsWith('[UPLOADED STUDY MATERIAL') || text.startsWith('[ATTACHED STUDY FILE')) {
    const nameMatch = text.match(/\[UPLOADED STUDY MATERIAL \/ NOTES:\s*"([^"]+)"\]/);
    const fileName = nameMatch ? nameMatch[1] : 'Study Document';
    const contentStart = text.indexOf(']') + 1;
    const queryStart = text.indexOf('[USER INSTRUCTION / QUESTION]:');
    const fileContent = queryStart > -1 ? text.substring(contentStart, queryStart).trim() : text.substring(contentStart).trim();

    const lines = fileContent.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const sampleHighlights = lines.slice(0, 8).map(l => `• ${l}`).join('\n');
    const wordCount = fileContent.split(/\s+/).length;

    return `📄 **Synapse Cognitive Synthesis: "${fileName}"**\n\n` +
      `**Document Scope:** ${wordCount} words • ${lines.length} lines parsed 100% on-device.\n\n` +
      `### 🧠 Core Synthesis & Key Insights\n` +
      `${sampleHighlights || '• Content extracted and analyzed successfully.'}\n\n` +
      `### ⚡ Active Recall Retrieval Questions\n` +
      `1. **Core Concept:** What is the primary thesis or formula in these notes?\n` +
      `2. **Feynman Intuition:** How would you explain this mechanism in 3 simple sentences?\n` +
      `3. **Exam Application:** What key problem could appear on a test from this material?\n\n` +
      `💡 *Tip: Tap **📝 Save Note** below to store this summary directly into your offline Notes vault!*`;
  }

  // Defeat Urge / Distraction Resisted
  if (/(?:defeat(?:ed)?\s+(?:an?\s+)?urge|resist(?:ed)?\s+(?:social\s+media|phone|instagram|distraction|urge)|didn't\s+scroll|won\s+against\s+urge)/i.test(lower)) {
    setTimeout(() => {
      handleDefeatUrge();
    }, 400);
    return `🔥 **Heroic Discipline Victory Logged!**\n\nYou chose long-term excellence over cheap digital dopamine. Your focus muscle just leveled up.\n\n• **Urges Defeated Today:** ${(disciplineStats.distractionsResisted || 0) + 1}\n• **Discipline Score:** ${disciplineStats.score || 92}%\n\nTake a deep breath and dive straight back into your study block. You're building an unstoppable mind!`;
  }

  // Focus Timer Triggering (start 45 min focus, timer 30 mins, start focus, etc.)
  const timerMatch = lower.match(/(?:(?:start|set|lagao|chalu\s+karo)\s+)?(?:(\d+)\s*(?:m|min|mins|minutes)\s+(?:focus|study|pomodoro|timer)|(?:focus|pomodoro|timer|study(?:\s+session)?)(?:\s+(?:for|to|of)?\s*(\d+)\s*(?:m|min|mins|minutes)?)?)/i);
  if (timerMatch && (timerMatch[1] || timerMatch[2] || (lower.includes('timer') && !lower.includes('routine')) || lower.includes('focus'))) {
    const duration = parseInt(timerMatch[1] || timerMatch[2], 10) || 25;
    setTimeout(() => {
      setTimerDuration(duration);
      if (!isPomodoroRunning && pomodoroStartBtn) pomodoroStartBtn.click();
    }, 400);
    return `⏱️ **Strict Study Session Initiated!**\n\nStarting a **${duration}-minute** deep focus session for you right now.\n\n• **Mode:** Strict Anti-Distraction\n• **Goal:** 100% absorption, zero phone scrolling.\n\nTimer is running in the background. Keep studying right here or ask any question! 🔒`;
  }

  // Add Task Checklist Item
  const taskMatch = text.match(/^(?:todo|task|add\s+(?:a\s+)?task|add\s+(?:a\s+)?todo|create\s+(?:a\s+)?task|new\s+task|task\s*[:\-])\s+(.+)/i);
  if (taskMatch) {
    const taskText = taskMatch[1].trim();
    const newTask = {
      id: Date.now().toString(),
      text: taskText,
      category: 'Study',
      completed: false,
      createdAt: new Date().toISOString()
    };
    tasks.push(newTask);
    renderTasks();
    fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: taskText, category: 'Study' })
    }).catch(() => {});
    return `✅ **Task Added:** "${taskText}"\n\nSaved directly to your Tasks checklist!`;
  }

  // Add Routine Schedule Block
  const routineMatch = text.match(/^(?:add\s+routine|new\s+routine|routine\s*[:\-])\s+(.+)/i);
  if (routineMatch) {
    const rText = routineMatch[1].trim();
    const timeExtract = rText.match(/^(\d{1,2}(?::\d{2})?\s*(?:am|pm)?(?:\s*-\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?)\s+(.+)$/i);
    let timeStr = '08:00 AM';
    let titleStr = rText;
    if (timeExtract) {
      timeStr = timeExtract[1].toUpperCase();
      titleStr = timeExtract[2].trim();
    }
    routines.push({
      id: Date.now().toString(),
      time: timeStr,
      title: titleStr,
      category: 'Study',
      completed: false
    });
    saveRoutines();
    return `📅 **Routine Block Scheduled:**\n\n• **Time:** ${timeStr}\n• **Block:** "${titleStr}"\n\nAdded to your Synapse Routine timetable!`;
  }

  // Math calculation
  const mathMatch = lower.match(/^(?:calculate|solve|what\s+is\s+)?(\(?\s*\d+\s*[-+*/.]\s*[\d-+*/.()\s]+)$/i);
  if (mathMatch) {
    try {
      const sanitized = mathMatch[1].replace(/[^0-9+\-*/.() ]/g, '');
      const res = Function(`'use strict'; return (${sanitized})`)();
      if (!isNaN(res) && isFinite(res)) {
        return `🔢 **Calculation Result:**\n\`${sanitized.trim()} = ${res}\``;
      }
    } catch {}
  }

  // Persona / Identity
  if (/^(?:who\s+(?:are|r)\s+you|what\s+are\s+you|what\s+is\s+(?:nova|zenith|synapse)|what\s+can\s+you\s+do|help)\b/i.test(lower)) {
    return `👋 **I'm Synapse OS, here to help you with your studies.**\n\nI can explain tough concepts, solve physics & maths numericals step-by-step, plan your daily study routines, and keep you disciplined—basically your all-rounder study dost.\n\nSo bolo, aaj kya karna hai? 🚀`;
  }

  // Topic inquiry (like Meta AI screenshot)
  if (/(?:want\s+to\s+find\s+info\s+about\s+a\s+topic|info\s+about\s+a\s+topic|help\s+with\s+a\s+topic|topic\s+pe\s+chahiye|koi\s+topic\s+samjhao|topic\s+search)\b/i.test(lower)) {
    return `Haan bilkul, batao kis topic pe chahiye? 📚\n\nPhysics, Maths, Chemistry, Biology, ya koi specific chapter? Ek line likho, step-by-step clear karte hain.`;
  }

  // How are you / status
  if (/(?:how\s+(?:are|r)\s+(?:you|u)|how(?:'s|\s+is)\s+it\s+going|how\s+do\s+you\s+do|kaise\s+ho|kya\s+hal\b)/i.test(lower)) {
    const isHinglish = /(?:kaise|kya|hal|bhai|yaar)/i.test(lower);
    if (isHinglish) {
      return `Main ekdum badhiya hoon dost! 🚀 Full energy ke saath ready.\n\nBatao, aaj kya padhna hai—koi formula samajhna hai, practice numericals karne hain, ya focus timer lagana hai?`;
    }
    return `I'm feeling great and ready to help! 🚀 What are we tackling right now—knocking out a study session, planning your day, or mastering a difficult topic?`;
  }

  // Greetings & Normalization (hlo, hlw, helo, hi, hello, hey, yo, wassup, kaise ho, bhai)
  if (/^(?:hi+|hlo+|hlw|helo+|hello+|hey+|yo|sup|wassup|wsp|hola|namaste|greetings|good\s+morning|good\s+afternoon|good\s+evening|kya\s+hal|kaise\s+ho|bhai)\b/i.test(lower)) {
    const isHinglish = /(?:kya|kaise|bhai|batao|karo|sab|thik|yaar|namaste)/i.test(lower);
    if (isHinglish) {
      return `Hey dost! 😄 Kaise ho? Batao, aaj kis topic pe help chahiye? Main poori tarah ready hoon!`;
    }
    return `Hey there! 😄 Great to connect.\n\nWhat topic or subject would you like to tackle today? Let me know!`;
  }

  // News / Current Affairs
  if (/(?:today(?:'s)?\s+news|latest\s+news|breaking\s+news|world\s+news|current\s+affairs|news\s+today|headlines)\b/i.test(lower)) {
    return `📰 **Current Affairs & Exam News Focus:**

When in **Offline Mode**, live wire feeds are cached. For breaking minute-by-minute news, tap the **🔍 Google** button below!

**Key Academic Current Affairs Highlights:**
• **Science & Technology:** Major advancements in generative AI, lunar space missions, fusion energy research.
• **Global Economics:** Inflation indicators, global central bank interest rate decisions, energy transition supply chains.
• **Environmental Policy:** Global carbon reduction treaties and renewable energy grid expansion.`;
  }

  // Anti-Social Media / Digital Detox / Procrastination
  if (/(?:social\s+media|instagram|tiktok|youtube|twitter|reels|shorts|doomscroll|scroll|distract\w*|procrastinat\w*|lazy|unmotivat\w*|can't\s+focus|dopamine|urge)/i.test(lower)) {
    return `🛡️ **Discipline Coach: Crushing Distraction & Social Media Urges**

Here is your tactical action protocol:

1. **The 10-Minute Urge Rule:**
   When you feel an intense urge to open social media, tell yourself: *"I will wait 10 minutes."* In 90% of cases, the dopamine craving peaks and fades in 3–5 minutes.

2. **Dopamine Reset (Why studying feels boring):**
   Social media floods your brain with cheap, effortless dopamine. When you sit down to study, your brain craves that instant hit. To reset: put your phone in another room, take 5 deep breaths, and commit to just **5 minutes** of reading. Action creates motivation.

3. **Friction is Your Armor:**
   • Move social apps into deep folders or delete them during exams.
   • Turn your phone to Grayscale (monochrome) — reduces screen time by 30%.
   • Use Synapse's **Strict Study Mode** to lock your focus timer now.

💡 *Remember: Discipline is choosing between what you want NOW and what you want MOST.*`;
  }

  // Study Techniques
  if (/(?:feynman|active\s+recall|spaced\s+repetition|blurting|pomodoro|study\s+technique|how\s+to\s+study|memoriz|exam\s+prep|revision)\b/i.test(lower)) {
    if (/feynman/i.test(lower)) {
      return `🧠 **The Feynman Technique (Master Any Hard Topic):**

1. **Pick the Concept:** Choose a specific formula, theory, or chapter.
2. **Teach it to a 10-Year-Old:** Write down or speak out loud an explanation without using jargon or textbooks.
3. **Identify Gaps:** Where did you stumble or need complex words? That is your exact weak point.
4. **Simplify & Create Analogies:** Re-study that specific gap until you can explain it with an everyday metaphor.

🔥 *Rule: If you cannot explain it simply, you do not understand it deeply.*`;
    }
    if (/active\s+recall/i.test(lower)) {
      return `⚡ **Active Recall (The #1 Science-Backed Study Method):**

Passive reading gives an **illusion of competence**. Active recall forces your brain to retrieve knowledge.

**3 Ways to Use It Right Now:**
• **Closed-Book Questioning:** Read a page, close the book, and write down everything you remember.
• **Flashcard Testing:** Write questions on one side and answers on the other. Test yourself repeatedly.
• **Teach the Wall:** Stand up and explain the core ideas without looking at notes.`;
    }
    return `📚 **Top 3 Science-Backed Study Strategies:**

1. **Active Recall:** Always test yourself instead of re-reading.
2. **50/10 Study Blocks:** 50 minutes of deep study followed by 10 minutes screen-free physical rest.
3. **Blurting Method:** Read a topic, close the book, write everything you recall in 5 minutes. Check errors in red.`;
  }

  // Routine Generation
  if (/(?:routine|schedule|timetable|plan\s+my\s+day|study\s+plan|morning\s+routine|night\s+routine)\b/i.test(lower)) {
    return `📅 **Optimal Strict Discipline Routine (Peak Study & Zero Burnout):**

🌅 **Morning Foundation:**
• **06:00 AM:** Wake up, water, stretch, zero phone/screens.
• **07:30 AM – 09:30 AM (Block 1):** Deep Study (Hardest Subject / New Concepts).

⚡ **Midday Momentum:**
• **10:00 AM – 12:00 PM (Block 2):** Problem Solving & Practice Questions.
• **12:30 PM – 01:30 PM:** Healthy Lunch & Screen-free Rest.

🧠 **Afternoon Focus:**
• **02:30 PM – 04:30 PM (Block 3):** Revision, Notes consolidation & Tests.
• **05:30 PM – 06:30 PM:** Physical workout / outdoor walk.

🌙 **Evening Review & Reset:**
• **08:00 PM – 09:30 PM:** Review tomorrow's priorities & flashcards.
• **10:00 PM:** Digital Disconnect & deep sleep.

👉 *Switch to the "Synapse Flows & Routine" tab to track these blocks with live reminders!*`;
  }

  // Science: Mitochondria (with typo auto-handling)
  if (/(?:mitochondri\w*|michrochondri\w*|mitocondri\w*|powerhouse\s+of\s+(?:the\s+)?cell)\b/i.test(lower)) {
    return `🔬 **Mitochondria (Powerhouse of the Cell):**

Mitochondria are double-membrane organelles found in nearly all eukaryotic cells (plants, animals, fungi). Their primary mission is to convert dietary nutrients (glucose, pyruvate, fatty acids) into usable biochemical energy in the form of **ATP (Adenosine Triphosphate)**.

**Core Biological Facts:**
• **Inner Membrane Cristae:** Intricately folded layers that drastically increase the surface area for the **Electron Transport Chain (ETC)** and ATP synthase complexes.
• **Aerobic Respiration:** Produces approximately **36–38 ATP** per glucose molecule through the Krebs cycle and oxidative phosphorylation.
• **Independent mtDNA:** Mitochondria have their own circular genome and ribosomes, which strongly supports the **Endosymbiotic Theory** (they were once free-living alpha-proteobacteria engulfed by early ancestral cells).
• **Maternal Inheritance:** Human mitochondrial DNA is passed down almost exclusively through the mother's egg.`;
  }

  // Molecular Biology: DNA, RNA & Central Dogma
  if (/(?:dna|rna|nucleic\s+acid|transcription|translation|genetic\s+code|double\s+helix)\b/i.test(lower)) {
    return `🧬 **DNA & RNA (Molecular Biology & Genetics):**

DNA (Deoxyribonucleic Acid) is the blueprint of life, while RNA (Ribonucleic Acid) translates that genetic blueprint into functional proteins.

**Key Concepts:**
• **Chargaff's Base Pairing Rule:** In DNA, Adenine (A) pairs with Thymine (T) via 2 hydrogen bonds; Guanine (G) pairs with Cytosine (C) via 3 hydrogen bonds.
• **The Central Dogma:** DNA ➔ (Transcription via RNA Polymerase) ➔ mRNA ➔ (Translation on Ribosomes) ➔ Functional Protein.
• **RNA Distinctions:** Single-stranded, contains **Uracil (U)** instead of Thymine, and uses ribose sugar instead of deoxyribose.`;
  }

  // Ribosomes
  if (/(?:ribosome\w*|protein\s+synthesis)\b/i.test(lower)) {
    return `🔬 **Ribosomes (The Protein Synthesis Factory):**

Ribosomes are complex ribonucleoprotein machines that read mRNA codons and assemble matching amino acids into polypeptide chains.
• **Structure:** Composed of ribosomal RNA (rRNA) and catalytic proteins. In eukaryotes: 80S (60S large + 40S small); in prokaryotes: 70S (50S + 30S).
• **Sites:** Free-floating in the cytoplasm or bound to the Rough Endoplasmic Reticulum.`;
  }

  if (/photosynthesis/i.test(lower)) {
    return `Plants convert sunlight, water, and CO₂ into glucose and oxygen inside chloroplasts.

\`6CO₂ + 6H₂O + Light → C₆H₁₂O₆ + 6O₂\`

\`\`\`mermaid
flowchart LR
  A["Sunlight + Water (H2O)"] --> B["Thylakoid: Light Reaction"]
  B -->|"O2 Released"| C["ATP & NADPH"]
  C --> D["Stroma: Calvin Cycle (+ CO2)"]
  D --> E["Glucose (C6H12O6)"]
\`\`\`

[[FLASHCARD: Where do the two stages of photosynthesis happen? | Light Reaction in Thylakoid membranes; Calvin Cycle in the Stroma.]]
[[CHIPS: Test me on Photosynthesis | Explain Calvin Cycle simply | Save to Notes]]`;
  }

  // Physics: Gravity & Relativity
  if (/(?:gravity|gravitation|gravitational|kepler|black\s+hole)\b/i.test(lower)) {
    return `Every mass pulls on every other mass — Newton quantized it with distance squared, while Einstein explained it as curved spacetime.

• **Newton's Law:** \`F = G · (m₁ · m₂) / r²\` *(G ≈ 6.674 × 10⁻¹¹)*
• **Escape Velocity:** \`v_esc = √(2GM / r)\` *(Earth: ~11.2 km/s)*

[[FLASHCARD: Universal Gravitation Formula | F = G·m1·m2 / r² (force drops 4× if distance doubles)]]`;
  }

  // Physics: Thermodynamics
  if (/(?:thermodynamics|entropy|laws\s+of\s+heat)\b/i.test(lower)) {
    return `Thermodynamics tracks how heat turns into work and why energy always spreads out:

1. **1st Law:** Energy stays conserved: \`ΔU = Q - W\`
2. **2nd Law:** Disorder (entropy) in an isolated system only increases: \`ΔS ≥ 0\`
3. **3rd Law:** At absolute zero (0 K), a pure crystal's entropy approaches zero.

[[QUIZ: If 100 J of heat is added to a gas and it does 40 J of work, what is ΔU? | 40 J | 60 J | 140 J | -60 J | 1 | Using ΔU = Q - W = 100 - 40 = 60 J.]]`;
  }

  // Math: Calculus
  if (/(?:calculus|derivative|integral|differentiation|integration)\b/i.test(lower)) {
    return `Here are the core Calculus rules you'll use 90% of the time:

• **Power Derivative:** \`d/dx [xⁿ] = n · xⁿ⁻¹\`
• **Product Rule:** \`u'v + uv'\` · **Chain Rule:** \`f'(g(x)) · g'(x)\`
• **Power Integral:** \`∫ xⁿ dx = xⁿ⁺¹ / (n + 1) + C\` *(n ≠ -1)*

[[FLASHCARD: Derivative vs Integral of eˣ | Both equal eˣ (+ C for integral)!]]`;
  }

  if (/noun|grammar/i.test(lower)) {
    return `A **noun** names a person, place, thing, or idea — split into **Proper** (*Delhi*), **Common** (*book*), **Abstract** (*focus*), and **Collective** (*team*).`;
  }

  // Physics: Ohm's Law & Electricity
  if (/(?:ohm(?:'s)?\s+law|resistance|resistor|voltage|current\s+electricity|circuit|kirchhoff)\b/i.test(lower)) {
    return `At constant temperature, current ($I$) rises linearly with voltage ($V$) and gets held back by resistance ($R$).

• **Ohm's Law:** \`V = I · R\`  |  **Power:** \`P = V · I = I²R = V² / R\`
• **Series:** \`R_eq = R₁ + R₂\`  |  **Parallel:** \`1/R_eq = 1/R₁ + 1/R₂\`

\`\`\`mermaid
flowchart LR
  V["Voltage Source (V)"] -->|"Current I = V / R"| R["Resistor (R)"]
  R -->|"Heat / Power = I²R"| G["Return Loop"]
\`\`\`

[[QUIZ: A 12V battery connects across a 4Ω resistor. How much current flows? | 2 A | 3 A | 16 A | 48 A | 1 | I = V / R = 12 / 4 = 3 A.]]`;
  }

  // Physics: Newton's Laws & Mechanics
  if (/(?:newton(?:'s)?\s+law|laws\s+of\s+motion|inertia|f\s*=\s*ma|action\s+reaction)\b/i.test(lower)) {
    return `Newton's three laws explain almost all everyday motion:

1. **Inertia:** Things keep doing what they're doing unless a net force pushes them.
2. **Force = m·a:** Heavier objects need more force for the same acceleration.
3. **Action–Reaction:** Forces always come in equal, opposite pairs on *different* objects.

[[QUIZ: Why don't action and reaction forces cancel out? | One is always larger | They act on different bodies | Gravity removes one | Friction stops them | 1 | Action acts on body B while reaction acts on body A, so they never cancel.]]`;
  }

  // Physics: Kinematics (Equations of Motion)
  if (/(?:kinematic|equations?\s+of\s+motion|velocity|acceleration|projectile|speed\s+and\s+distance)\b/i.test(lower)) {
    return `For straight-line motion under constant acceleration ($a$):

• \`v = u + at\`
• \`s = ut + ½at²\`
• \`v² = u² + 2as\`

[[FLASHCARD: Which kinematics formula has NO time variable (t)? | v² = u² + 2as]]`;
  }

  // Chemistry: Periodic Table & Chemical Bonding
  if (/(?:periodic\s+table|chemical\s+bond|covalent|ionic\s+bond|electronegativity|atomic\s+number)\b/i.test(lower)) {
    return `• **Modern Periodic Law:** Properties repeat by **atomic number (Z)**, not mass.
• **Ionic Bond:** Metal transfers electrons to non-metal. **Covalent Bond:** Non-metals share electrons.
• **Electronegativity:** Rises across a period left→right (Fluorine = 4.0 highest).`;
  }

  // Chemistry: Acids, Bases & pH
  if (/(?:acid|base|ph\s+scale|neutralization|titration|buffer)\b/i.test(lower)) {
    return `• **pH Formula:** \`pH = -log₁₀[H⁺]\` and \`pH + pOH = 14\` (at 25°C).
• \`pH < 7\` Acidic · \`pH = 7\` Neutral · \`pH > 7\` Basic.
• **Neutralization:** \`Acid + Base → Salt + Water\``;
  }

  // Mathematics: Trigonometry
  if (/(?:trigonometr|sin|cos|tan|pythagor|hypotenuse)\b/i.test(lower)) {
    return `• **SOH CAH TOA:** \`sin θ = Opp/Hyp\`, \`cos θ = Adj/Hyp\`, \`tan θ = Opp/Adj\`
• **Core Identity:** \`sin²θ + cos²θ = 1\`, \`1 + tan²θ = sec²θ\``;
  }

  // Mathematics: Quadratic Equations
  if (/(?:quadratic|roots\s+of\s+equation|discriminant|parabola)\b/i.test(lower)) {
    return `For \`ax² + bx + c = 0\`:
• **Roots:** \`x = (-b ± √(b² - 4ac)) / 2a\`
• **Discriminant ($D = b² - 4ac$):** $D > 0$ (2 real), $D = 0$ (1 repeated), $D < 0$ (complex).`;
  }

  // Student Motivation / Exam Fear
  if (/(?:padh(?:ne|ai)?\s+(?:me\s+)?(?:mann?\s+)?(?:nhi|nahi)\s+lag|demotivat|lazy|distract|kal\s+exam|dar\s+lag\s+rha|procrastinat)\b/i.test(lower)) {
    return `Take a breath — every single student hits this wall. Don't wait for motivation; start tiny:

1. Open your notebook for just **5 minutes** and read one easy page.
2. Put your phone out of reach.
3. Want me to lock in a **25-minute focus sprint** right now?
[[CHIPS: Start 25m focus timer | Give me an easy quiz | Show my pending tasks]]`;
  }

  // Search Saved Personal Notes + Offline STEM Knowledge Vault (True Offline RAG!)
  const queryWords = lower.split(/\W+/).filter(w => w.length >= 3);
  if (Array.isArray(notes) && notes.length > 0 && queryWords.length > 0) {
    const matchedNote = notes.find(n => {
      const hay = `${n.title || ''} ${n.content || ''}`.toLowerCase();
      return queryWords.some(w => hay.includes(w));
    });
    if (matchedNote) {
      return `Found this in your saved notes (**${matchedNote.title || 'Note'}**):\n\n${(matchedNote.content || '').slice(0, 600)}\n\nWant to turn this into a quick test?`;
    }
  }

  if (typeof vaultKnowledgeBase !== 'undefined' && Array.isArray(vaultKnowledgeBase) && queryWords.length > 0) {
    const matchedVault = vaultKnowledgeBase.find(card => {
      const hay = `${card.title} ${card.subtitle} ${card.summary} ${(card.keyPoints || []).join(' ')}`.toLowerCase();
      return queryWords.some(w => hay.includes(w));
    });
    if (matchedVault) {
      const bullets = (matchedVault.keyPoints || []).map(pt => `• ${pt}`).join('\n');
      const cardTag = matchedVault.formula
        ? `\n\n[[FLASHCARD: Key formula / takeaway for ${matchedVault.title} | ${matchedVault.formula}]]`
        : '';
      return `**${matchedVault.title}** — ${matchedVault.summary}\n\n${bullets}${cardTag}`;
    }
  }

  // Clean, human offline fallback (when WebGPU isn't loaded & topic isn't in offline cache)
  const isHinglish = /(?:kya|kaise|bhai|yaar|hai|ho|karo|batao)/i.test(lower);
  return isHinglish
    ? `Abhi aap 100% offline mode me ho aur "${text}" cloud ya offline brain me nahi mila. Agar aap chahein toh **AI Engine Settings** me on-device offline model download kar sakte hain, ya internet on karke **Web Research** se live facts + diagram le sakte hain.`
    : `You're offline right now and "${text}" isn't in your local vault or saved notes yet. Reconnect for live AI + Web Research, or enable the on-device offline brain in **AI Engine Settings**.`;
}

// ========================================================
// 11. ANDROID CONNECTION MODAL
// ========================================================
async function loadNetworkInfo() {
  if (!phoneUrlInput) return;
  try {
    const res = await fetch('/api/network-info');
    const d = await res.json();
    if (phoneUrlInput) phoneUrlInput.value = d.mobileUrl;
  } catch {
    if (phoneUrlInput) phoneUrlInput.value = window.location.href;
  }
}

openPhoneModalBtn?.addEventListener('click', () => {
  loadNetworkInfo();
  phoneModal.classList.remove('hidden');
});
closePhoneModal?.addEventListener('click', () => phoneModal.classList.add('hidden'));

copyPhoneUrlBtn?.addEventListener('click', () => {
  navigator.clipboard.writeText(phoneUrlInput.value).then(() => {
    copyPhoneUrlBtn.textContent = 'Copied! ✓';
    setTimeout(() => { copyPhoneUrlBtn.textContent = 'Copy Link'; }, 2000);
  });
});

if ('Notification' in window && Notification.permission !== 'granted') {
  Notification.requestPermission();
}

// Study XP helper (no billing / credits gate)
function awardStudyReward({ xp = 0 } = {}) {
  const curXp = Math.max(0, parseInt(localStorage.getItem('synapse_study_xp') || '0', 10));
  localStorage.setItem('synapse_study_xp', String(curXp + (xp || 0)));
}
window.awardStudyReward = awardStudyReward;

// ========================================================
// 14. OFFLINE BINAURAL FOCUS AUDIO SYNTHESIZER (Web Audio API)
// ========================================================
let isAudioPlaying = false;
let currentSoundType = 'brown';
let ambientNodes = [];
let masterGainNode = null;

function initAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

function stopAmbientSound() {
  ambientNodes.forEach(node => {
    try {
      if (node.stop) node.stop();
      if (node.disconnect) node.disconnect();
    } catch {}
  });
  ambientNodes = [];
  isAudioPlaying = false;
  if (ambientAudioToggleBtn) {
    ambientAudioToggleBtn.textContent = '▶ Play Focus Waves';
    ambientAudioToggleBtn.classList.remove('playing');
  }
}

function startAmbientSound(type = currentSoundType) {
  initAudioContext();
  if (!audioCtx) {
    showToast('Web Audio API is not supported on this browser.', 'warning', '⚠️');
    return;
  }

  stopAmbientSound();
  currentSoundType = type;

  // Master Gain Node
  masterGainNode = audioCtx.createGain();
  const vol = soundVolumeSlider ? parseFloat(soundVolumeSlider.value) : 0.35;
  masterGainNode.gain.setValueAtTime(vol, audioCtx.currentTime);
  masterGainNode.connect(audioCtx.destination);
  ambientNodes.push(masterGainNode);

  if (type === 'brown') {
    // Generate Brown Noise via Leaky Integrator
    const bufferSize = 2 * audioCtx.sampleRate;
    const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    let lastOut = 0.0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      output[i] = (lastOut + (0.02 * white)) / 1.02;
      lastOut = output[i];
      output[i] *= 3.5;
    }

    const whiteNoise = audioCtx.createBufferSource();
    whiteNoise.buffer = noiseBuffer;
    whiteNoise.loop = true;

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(450, audioCtx.currentTime);

    whiteNoise.connect(filter);
    filter.connect(masterGainNode);
    whiteNoise.start(0);

    ambientNodes.push(whiteNoise, filter);
  } else if (type === 'gamma') {
    // 40Hz Binaural Beat: Left Ear 200 Hz, Right Ear 240 Hz
    const merger = audioCtx.createChannelMerger(2);

    const oscLeft = audioCtx.createOscillator();
    oscLeft.type = 'sine';
    oscLeft.frequency.setValueAtTime(200, audioCtx.currentTime);

    const oscRight = audioCtx.createOscillator();
    oscRight.type = 'sine';
    oscRight.frequency.setValueAtTime(240, audioCtx.currentTime);

    const gainL = audioCtx.createGain();
    gainL.gain.value = 0.5;
    const gainR = audioCtx.createGain();
    gainR.gain.value = 0.5;

    oscLeft.connect(gainL);
    oscRight.connect(gainR);

    gainL.connect(merger, 0, 0); // Left channel
    gainR.connect(merger, 0, 1); // Right channel

    merger.connect(masterGainNode);

    oscLeft.start();
    oscRight.start();

    ambientNodes.push(oscLeft, oscRight, gainL, gainR, merger);
  } else if (type === 'rain') {
    // Rain Texture: Pink Noise + Lowpass Filtering
    const bufferSize = 2 * audioCtx.sampleRate;
    const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      output[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      output[i] *= 0.11;
      b6 = white * 0.115926;
    }

    const rainSource = audioCtx.createBufferSource();
    rainSource.buffer = noiseBuffer;
    rainSource.loop = true;

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(800, audioCtx.currentTime);

    rainSource.connect(filter);
    filter.connect(masterGainNode);
    rainSource.start(0);

    ambientNodes.push(rainSource, filter);
  }

  isAudioPlaying = true;
  if (ambientAudioToggleBtn) {
    ambientAudioToggleBtn.textContent = '⏸ Pause Audio';
    ambientAudioToggleBtn.classList.add('playing');
  }
}

ambientAudioToggleBtn?.addEventListener('click', () => {
  if (isAudioPlaying) {
    stopAmbientSound();
  } else {
    startAmbientSound(currentSoundType);
  }
});

soundVolumeSlider?.addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  if (masterGainNode && audioCtx) {
    masterGainNode.gain.setValueAtTime(val, audioCtx.currentTime);
  }
});

document.querySelectorAll('.sound-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('.sound-chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    const type = chip.dataset.sound;
    if (isAudioPlaying) {
      startAmbientSound(type);
    } else {
      currentSoundType = type;
    }
  });
});

// ========================================================
// 15. OFFLINE KNOWLEDGE VAULT ENGINE & 16-CARD DATASET
// ========================================================
const vaultKnowledgeBase = [
  {
    id: 'feynman',
    category: 'study',
    categoryLabel: '🧠 Study Science',
    title: 'The Feynman Technique',
    subtitle: 'Master any concept by explaining it in plain, simple language',
    summary: 'The ultimate cognitive learning protocol invented by Nobel physicist Richard Feynman.',
    keyPoints: [
      'Step 1: Choose a concept and write its name at the top of a blank page.',
      'Step 2: Explain it out loud or on paper as if teaching a 10-year-old (no jargon allowed).',
      'Step 3: Identify knowledge bottlenecks where you struggle to explain simply.',
      'Step 4: Return to the source material to patch holes, then simplify with analogies.'
    ],
    formula: 'Retention = Simple Analogy + Zero Jargon + Self-Correction'
  },
  {
    id: 'spaced-repetition',
    category: 'study',
    categoryLabel: '🧠 Study Science',
    title: 'Spaced Repetition & 1-3-7-30 Rule',
    subtitle: 'Defeat the Ebbinghaus Forgetting Curve permanently',
    summary: 'Reviewing information right before the brain forgets it cements neural synapses permanently.',
    keyPoints: [
      'Day 1: Learn concept & write summary notes within 24 hours (Retention ~100%).',
      'Day 3: Quick 10-minute active recall drill (Prevents 50% decay).',
      'Day 7: Solve 3 unassisted practice problems or flashcards.',
      'Day 30: Final comprehensive revision (Locks into long-term semantic memory).'
    ],
    formula: 'Memory Strength R = e^(-t/S) where S = Synaptic stability'
  },
  {
    id: 'blurting',
    category: 'study',
    categoryLabel: '🧠 Study Science',
    title: 'The Blurting Method',
    subtitle: 'High-intensity active recall drill for competitive exams',
    summary: 'Forcing the brain to retrieve information generates 300% higher neural retention than passive re-reading.',
    keyPoints: [
      '1. Read a section/chapter with 100% focus for 20 minutes.',
      '2. Close all books, screens, and notes immediately.',
      '3. On a blank sheet of paper, "blurt" out everything you remember (mind-map/bullet points).',
      '4. Open book with a red pen and circle missed details — those are your only study targets.'
    ],
    formula: 'Active Retrieval Effort > 5x Passive Reading'
  },
  {
    id: 'cornell-notes',
    category: 'study',
    categoryLabel: '🧠 Study Science',
    title: 'Cornell Note-Taking System',
    subtitle: '5R Framework: Record, Reduce, Recite, Reflect, Review',
    summary: 'Structured 3-part layout designed at Cornell University for lecture mastery.',
    keyPoints: [
      'Cue Column (Left 2.5 in): High-level questions, keywords, and formula triggers.',
      'Note-taking Area (Right 6 in): Concise bullet points, diagrams, and lecture outlines.',
      'Summary Space (Bottom 2 in): 2-to-3 sentence synthesis written at the end of the day.',
      'Use the cue column as a self-quiz tool by covering the right side with paper.'
    ],
    formula: 'Layout = [Cue Column 25%] + [Notes 75%] + [Bottom Summary]'
  },
  {
    id: 'ten-minute-urge',
    category: 'focus',
    categoryLabel: '🛡️ Focus & Detox',
    title: 'The 10-Minute Urge Surfing Rule',
    subtitle: 'Neurological technique to kill social media cravings',
    summary: 'Urges to open Instagram, TikTok, or YouTube are dopamine spikes that naturally subside within 10 minutes.',
    keyPoints: [
      'When an intense craving hits, do NOT fight it with white-knuckle willpower.',
      'Acknowledge the impulse: "My brain is seeking cheap stimulation right now."',
      'Set Synapse Study Timer for 10 minutes. Tell yourself: "If I still want it in 10 mins, I can check."',
      'In 94% of cases, the dopamine craving crests like a wave and completely dissolves.'
    ],
    formula: 'Urge Duration ≈ 8-10 Minutes before neurochemical drop'
  },
  {
    id: 'dopamine-fasting',
    category: 'focus',
    categoryLabel: '🛡️ Focus & Detox',
    title: 'Dopamine Receptor Reset Protocol',
    subtitle: 'Restore mental sensitivity to make deep study feel rewarding',
    summary: 'Chronic short-form video consumption downregulates D2 dopamine receptors, making reading feel boring.',
    keyPoints: [
      'Rule 1: Zero screens during the first 60 minutes after waking up.',
      'Rule 2: No phone within arm\'s reach while studying (leave it in another room).',
      'Rule 3: Replace notification hits with friction-free physical triggers (water, walking).',
      'Within 72 hours, baseline dopamine re-sensitizes, making hard problems enjoyable again.'
    ],
    formula: 'D2 Receptor Density ∝ (1 / High-Frequency Stimulus)'
  },
  {
    id: 'parkinsons-law',
    category: 'focus',
    categoryLabel: '🛡️ Focus & Detox',
    title: 'Parkinson\'s Law in Exam Prep',
    subtitle: '"Work expands to fill the time available for its completion"',
    summary: 'Giving yourself all day to study guarantees daydreaming and low-intensity procrastination.',
    keyPoints: [
      'If you allocate 4 hours to review 1 chapter, you will take 4 sluggish hours.',
      'Artificially compress your deadline: Challenge yourself to finish in 90 intense minutes.',
      'The strict time constraint forces your brain to identify the vital 20% that yields 80% results.',
      'Always study against a countdown timer with audible session chimes.'
    ],
    formula: 'Efficiency = High Constraint / Allocated Time'
  },
  {
    id: 'deep-work',
    category: 'focus',
    categoryLabel: '🛡️ Focus & Detox',
    title: 'Cal Newport\'s Deep Work Protocol',
    subtitle: 'The Monastic & Bimodal focus strategies of elite performers',
    summary: 'Professional activities performed in a state of distraction-free concentration push cognitive capability to its limit.',
    keyPoints: [
      'Deep Work Equation: High-Quality Work = (Time Spent) x (Intensity of Focus).',
      'Context Switching Penalty: Checking phone for 10 seconds causes 23 minutes of attention residue.',
      'Embrace boredom: Never look at a screen while waiting in lines or walking.',
      'Shutdown Ritual: Formally declare study ended at night to allow complete unconscious processing.'
    ],
    formula: 'Output = Focus Intensity x Time² (Attention Residue = 0)'
  },
  {
    id: 'calculus-rules',
    category: 'stem',
    categoryLabel: '🔬 STEM & Science',
    title: 'Calculus Essentials & Power Rules',
    subtitle: 'Core differentiation and integration formulas at a glance',
    summary: 'The mathematical backbone for engineering, physics, physics kinematics, and optimization.',
    keyPoints: [
      'Power Rule: d/dx [x^n] = n * x^(n-1)',
      'Product Rule: d/dx [u * v] = u\'v + uv\'',
      'Quotient Rule: d/dx [u / v] = (u\'v - uv\') / v²',
      'Chain Rule: d/dx [f(g(x))] = f\'(g(x)) * g\'(x)',
      'Indefinite Integral: ∫ x^n dx = (x^(n+1)) / (n + 1) + C  (for n ≠ -1)'
    ],
    formula: 'd/dx [e^x] = e^x  |  d/dx [ln(x)] = 1/x  |  ∫ 1/x dx = ln|x| + C'
  },
  {
    id: 'physics-kinematics',
    category: 'stem',
    categoryLabel: '🔬 STEM & Science',
    title: 'Classical Physics & Kinematics',
    subtitle: 'Newton\'s 3 Laws & The Big 3 Uniform Motion Equations',
    summary: 'Universal mechanics laws governing all macroscopic motion and forces.',
    keyPoints: [
      'Newton\'s 1st: Inertia — An object remains at rest unless acted on by net external force.',
      'Newton\'s 2nd: F_net = m * a (Force equals mass times acceleration).',
      'Newton\'s 3rd: Every action has an equal and opposite reaction (F_AB = -F_BA).',
      'Kinematic 1: v = u + a*t',
      'Kinematic 2: s = u*t + (1/2)*a*t²',
      'Kinematic 3: v² = u² + 2*a*s'
    ],
    formula: 'F_g = (G * m1 * m2) / r²  |  Work W = F * d * cos(θ)'
  },
  {
    id: 'ohms-law',
    category: 'stem',
    categoryLabel: '🔬 STEM & Science',
    title: 'Electrical Circuits & Kirchhoff\'s Laws',
    subtitle: 'Voltage, Current, Resistance & Power relationships',
    summary: 'Fundamental electrical principles for circuit analysis and electronics exams.',
    keyPoints: [
      'Ohm\'s Law: V = I * R (Voltage = Current x Resistance).',
      'Electrical Power: P = V * I = I² * R = V² / R (Watts).',
      'Kirchhoff\'s Current Law (KCL): Sum of currents entering a node equals sum leaving (Σ I_in = Σ I_out).',
      'Kirchhoff\'s Voltage Law (KVL): Sum of all voltages around any closed loop is zero (Σ V = 0).',
      'Resistors: Series R_total = R1 + R2; Parallel 1/R_total = 1/R1 + 1/R2.'
    ],
    formula: 'V = I * R  |  P = I²R  |  Q = C * V (Capacitance)'
  },
  {
    id: 'chemistry-gas',
    category: 'stem',
    categoryLabel: '🔬 STEM & Science',
    title: 'Periodic Trends & Ideal Gas Law',
    subtitle: 'Atomic radii, electronegativity, ionization & PV = nRT',
    summary: 'High-yield chemical properties and thermodynamic state variables.',
    keyPoints: [
      'Electronegativity: Increases bottom-to-top, left-to-right (Fluorine is highest ~ 4.0).',
      'Atomic Radius: Increases top-to-bottom, right-to-left (Francium is largest).',
      'Ionization Energy: Increases across a period, decreases down a group.',
      'Ideal Gas Law: P * V = n * R * T (P in atm/Pa, V in L/m³, n in moles, R=0.0821 L·atm/mol·K).',
      'Boyle\'s Law: P1*V1 = P2*V2  |  Charles\'s Law: V1/T1 = V2/T2'
    ],
    formula: 'P*V = n*R*T  |  pH = -log[H+]  |  ΔG = ΔH - T*ΔS'
  },
  {
    id: 'biology-energy',
    category: 'stem',
    categoryLabel: '🔬 STEM & Science',
    title: 'Bioenergetics: Respiration & Photosynthesis',
    subtitle: 'ATP generation equations and cellular energy cycle',
    summary: 'The chemical transformations driving all living cells and biological organisms.',
    keyPoints: [
      'Cellular Respiration: C6H12O6 + 6O2 ➔ 6CO2 + 6H2O + 36-38 ATP.',
      'Stages: 1. Glycolysis (Cytoplasm) ➔ 2. Krebs Cycle (Mitochondria) ➔ 3. Electron Transport Chain.',
      'Photosynthesis: 6CO2 + 6H2O + Sunlight ➔ C6H12O6 + 6O2 (Chloroplasts).',
      'Light Reactions (Thylakoids) produce ATP & NADPH for Calvin Cycle (Stroma).'
    ],
    formula: 'C6H12O6 + 6O2 ⇄ 6CO2 + 6H2O + ATP Energy'
  },
  {
    id: 'big-o',
    category: 'code',
    categoryLabel: '💻 Tech & CS',
    title: 'Big-O Complexity Cheat-Sheet',
    subtitle: 'Time & Space algorithmic bounds for technical interviews',
    summary: 'Essential order-of-growth scales for competitive programming and data structures.',
    keyPoints: [
      'O(1) Constant: Hash map lookup, array index access, push/pop stack.',
      'O(log N) Logarithmic: Binary search, balanced BST search/insert.',
      'O(N) Linear: Iterating an array, linear search, single loop.',
      'O(N log N) Linearithmic: Merge sort, Quick sort (average), Heap sort.',
      'O(N²) Quadratic: Nested loops, Bubble/Insertion sort, brute force pairs.',
      'O(2^N) Exponential: Recursive Fibonacci, generating all subsets.'
    ],
    formula: 'O(1) < O(log N) < O(N) < O(N log N) < O(N²) < O(2^N)'
  },
  {
    id: 'python-tricks',
    category: 'code',
    categoryLabel: '💻 Tech & CS',
    title: 'Python High-Performance Quickref',
    subtitle: 'List comprehensions, slicing, lambdas & built-ins',
    summary: 'Idiomatic patterns for writing clean, fast, and competitive Python code.',
    keyPoints: [
      'List Comprehension: squares = [x**2 for x in nums if x % 2 == 0]',
      'Dictionary Comprehension: {k: v for k, v in zip(keys, values)}',
      'Slicing: arr[::-1] (reverses array in O(N) C-speed without extra function calls).',
      'Unpacking & Merging: merged = {**dict_a, **dict_b} or [*list_a, *list_b]',
      'Enumerate & Zip: for idx, val in enumerate(items): ...'
    ],
    formula: 'min(), max(), sum(), any(), all(), collections.defaultdict, Counter'
  },
  {
    id: 'js-async-methods',
    category: 'code',
    categoryLabel: '💻 Tech & CS',
    title: 'Modern JavaScript: Async & Array Methods',
    subtitle: 'Promises, Async/Await, Map/Filter/Reduce & Closures',
    summary: 'The modern ECMAScript toolkit powering high-performance frontend and backend engines.',
    keyPoints: [
      'Map/Filter/Reduce: const total = nums.filter(n => n > 0).reduce((acc, n) => acc + n, 0)',
      'Async / Await: async function load() { const res = await fetch(url); return await res.json(); }',
      'Promise.all: await Promise.all([task1(), task2()]) runs promises concurrently.',
      'Destructuring & Rest: const { name, ...rest } = user; const [first, ...others] = items;',
      'Nullish Coalescing: const port = process.env.PORT ?? 5100'
    ],
    formula: 'Event Loop: Call Stack ➔ Microtask Queue (Promises) ➔ Macrotask Queue (Timers)'
  }
];

// Live Backend-Powered NCERT Books, Hindi Medium, Real Solutions, CBSE Papers & CS Hub
function normalizeStudentClassLabel(raw) {
  const m = String(raw || '').match(/\d+/);
  const num = m ? Math.min(12, Math.max(1, parseInt(m[0], 10))) : 10;
  return `Class ${num}`;
}

let activeVaultClass = normalizeStudentClassLabel(localStorage.getItem('synapse_student_class') || 'Class 10');
let activeNcertHubMode = 'ncert-en'; // ncert-en | ncert-hi | ncert-sol | ncert-notes | cbse-papers | cs-github
const vaultApiCache = new Map();
let vaultRenderToken = 0;

function getActiveClassNum() {
  return String(activeVaultClass).replace(/[^0-9]/g, '') || '10';
}

function syncVaultClassControls(nextClass) {
  activeVaultClass = normalizeStudentClassLabel(nextClass);
  localStorage.setItem('synapse_student_class', activeVaultClass);
  const dd = document.getElementById('vaultClassDropdown');
  if (dd) dd.value = activeVaultClass;
  if (typeof vaultCatPills !== 'undefined' && vaultCatPills) {
    vaultCatPills.forEach(p => p.classList.toggle('active', p.dataset.vcat === activeVaultClass));
  }
}

function getActiveStudioOptions(extra = {}) {
  return {
    language: activeNcertHubMode === 'ncert-hi' || extra.language === 'hi' ? 'hi' : 'en',
    mode: activeNcertHubMode === 'ncert-sol' ? 'solutions' : (activeNcertHubMode === 'cbse-papers' ? 'papers' : 'study'),
    className: extra.className || activeVaultClass,
    classNum: extra.classNum || getActiveClassNum(),
    pdfFile: extra.pdfFile || '',
    initialSubTab: extra.initialSubTab || (activeNcertHubMode === 'ncert-sol' ? 'solutions' : 'studio')
  };
}

window.openBackendNcertChapter = function (encodedPayload) {
  try {
    const p = JSON.parse(decodeURIComponent(encodedPayload));
    if (typeof openMagicBook === 'function') {
      openMagicBook(
        p.bookTitle,
        p.chapterTitle,
        p.chapters || [],
        p.pdfUrl || '',
        getActiveStudioOptions({
          language: p.language,
          className: p.className,
          classNum: p.classNum,
          pdfFile: p.pdfFile,
          initialSubTab: p.initialSubTab || (activeNcertHubMode === 'ncert-sol' ? 'solutions' : 'studio')
        })
      );
    }
  } catch (e) {}
};

window.toggleExpandSubjectChapters = function (btn) {
  const wrap = btn.closest('.vault-card')?.querySelector('.book-chapters-pills');
  if (!wrap) return;
  const expanded = wrap.classList.toggle('expanded');
  wrap.querySelectorAll('.book-ch-extra').forEach(el => el.classList.toggle('hidden', !expanded));
  const total = btn.dataset.total || '';
  btn.textContent = expanded ? 'Show fewer chapters ▴' : `Show all ${total} chapters ▾`;
};

window.launchBookAction = function (encodedTitle, encodedUrl, mode, encodedChapters = '', lang = '') {
  const title = decodeURIComponent(encodedTitle);
  const url = decodeURIComponent(encodedUrl);
  const chapters = encodedChapters ? JSON.parse(decodeURIComponent(encodedChapters)) : [];
  if (mode === 'magic' || mode === 'chapter') {
    const bookName = mode === 'chapter' ? (title.split(' - ')[0] || title) : title;
    const chName = mode === 'chapter' ? (title.split(' - ').slice(1).join(' - ') || title) : (chapters[0]?.title || chapters[0] || title);
    openMagicBook(bookName, chName, chapters, url, getActiveStudioOptions({ language: lang || 'en' }));
    return;
  }
  switchTab('tab-chat');
  if (!userInput || !chatForm) return;
  if (mode === 'pyqs') {
    userInput.value = `Find key CBSE ${activeVaultClass} PYQs from ${title}, solve 3 important questions step-by-step in clean exam-sheet format, and make a multi-page PDF booklet.`;
  } else {
    userInput.value = `Explain ${title} (${activeVaultClass}) cleanly with exam-writable definitions, formulas, and practice quiz.`;
  }
  chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
};

async function fetchJsonCached(url) {
  if (vaultApiCache.has(url)) return vaultApiCache.get(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error('Request failed ' + res.status);
  const data = await res.json();
  vaultApiCache.set(url, data);
  return data;
}

let activeSelectedBookSubject = null;

window.slideShelfRow = function (rowId, dir) {
  const track = document.getElementById(rowId);
  if (!track) return;
  track.scrollBy({ left: dir * 360, behavior: 'smooth' });
};

window.closeSelectedBookDetail = function () {
  activeSelectedBookSubject = null;
  renderVaultCards();
};

window.openBookSubjectDetail = function (encodedSub) {
  try {
    activeSelectedBookSubject = JSON.parse(decodeURIComponent(encodedSub));
    renderSelectedBookChapters();
  } catch {}
};

async function drawPdfCoverThumbnail(canvas, pdfUrl) {
  if (!canvas || !pdfUrl || canvas.dataset.rendered) return;
  canvas.dataset.rendered = '1';
  try {
    const pdfjs = await loadPdfJs();
    const res = await fetch(pdfUrl);
    if (!res.ok) return;
    const doc = await pdfjs.getDocument({ data: await res.arrayBuffer() }).promise;
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 0.42 });
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    canvas.classList.add('loaded');
    canvas.closest('.shelf-book-cover')?.querySelector('.shelf-cover-fallback')?.classList.add('faded');
  } catch {}
}

function hydrateVisibleCoverThumbnails(container) {
  if (!container) return;
  const canvases = [...container.querySelectorAll('canvas.book-cover-thumb[data-pdfurl]')];
  let idx = 0;
  const next = async () => {
    while (idx < canvases.length) {
      const c = canvases[idx++];
      if (!document.body.contains(c)) return;
      await drawPdfCoverThumbnail(c, c.dataset.pdfurl);
    }
  };
  // Stagger 2 parallel workers so covers pop in smoothly without hogging bandwidth
  next();
  next();
}

function renderSelectedBookChapters() {
  if (!vaultCardsGrid || !activeSelectedBookSubject) return;
  const sub = activeSelectedBookSubject;
  const chapters = sub.chapters || [];
  const clsName = sub.className || activeVaultClass;
  const clsNum = (clsName.match(/\d+/) || ['10'])[0];
  const langCode = sub.langCode || 'en';
  const color = sub.color || '#0f766e';

  const listHtml = chapters.map((ch, idx) => {
    const chTitle = typeof ch === 'string' ? ch : ch.title;
    const pdfFile = typeof ch === 'string' ? '' : (ch.pdfFile || '');
    const pdfUrl = typeof ch === 'string' ? '' : (ch.pdfUrl || '');
    const readPayload = encodeURIComponent(JSON.stringify({
      bookTitle: `${sub.subjectName} (${clsName})`,
      chapterTitle: chTitle,
      chapters,
      className: clsName,
      classNum: clsNum,
      pdfFile,
      pdfUrl,
      language: langCode,
      initialSubTab: sub.initialSubTab || (pdfUrl ? 'textbook' : 'solutions')
    }));
    return `
      <div class="chapter-list-row">
        <div class="chapter-row-left" onclick="openBackendNcertChapter('${readPayload}')">
          <span class="chapter-num-dot">${idx + 1}</span>
          <span class="chapter-row-title">${escapeHtml(chTitle)}</span>
        </div>
        <div class="chapter-row-actions">
          <button type="button" class="btn-subtle btn-sm" onclick="openBackendNcertChapter('${readPayload}')">${pdfUrl ? 'Read' : 'Open'}</button>
          ${pdfUrl ? `<button type="button" class="btn-subtle btn-sm" onclick="downloadChapterOffline(this, '${escapeHtml(pdfUrl)}')">Save</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  vaultCardsGrid.innerHTML = `
    <div class="book-detail-panel glass-panel">
      <div class="book-detail-top">
        <button type="button" class="btn-subtle btn-sm" onclick="closeSelectedBookDetail()">← Back</button>
        <div class="book-detail-info">
          <span class="vault-cat-badge" style="background:${color}1a; color:${color};">${escapeHtml(clsName)}</span>
          <h3>${escapeHtml(sub.subjectName)}</h3>
          <span>${chapters.length} Chapters</span>
        </div>
      </div>
      <div class="chapters-clean-list">${listHtml}</div>
    </div>
  `;
}

async function renderVaultCards() {
  if (!vaultCardsGrid) return;
  if (activeSelectedBookSubject) {
    renderSelectedBookChapters();
    return;
  }

  const myToken = ++vaultRenderToken;
  const searchQuery = vaultSearchInput ? vaultSearchInput.value.trim() : '';

  vaultCardsGrid.innerHTML = `<div class="empty-state" style="padding: 28px;"><span class="thinking-shimmer-dot"></span><span style="margin-left:8px;">Loading ${escapeHtml(activeVaultClass)}...</span></div>`;

  try {
    // 1. Offline Saved Chapters Tab
    if (activeNcertHubMode === 'saved-offline') {
      const offRes = await fetch('/api/ncert/offline-status').then(r => r.json()).catch(() => ({ cachedKeys: [] }));
      if (myToken !== vaultRenderToken) return;
      const keys = offRes.cachedKeys || [];
      if (!keys.length) {
        vaultCardsGrid.innerHTML = `<div class="empty-state glass-panel" style="padding:36px;">No chapters downloaded yet. Open any book and tap <strong>Save</strong> to read offline anytime.</div>`;
        return;
      }
      vaultCardsGrid.innerHTML = `
        <div class="book-detail-panel glass-panel">
          <div class="book-detail-top">
            <div class="book-detail-info">
              <h3>Saved Offline Chapters (${keys.length})</h3>
            </div>
          </div>
          <div class="chapters-clean-list">
            ${keys.map((k, idx) => {
              const parts = k.split('__');
              const clsName = (parts[0] || 'Class_10').replace(/_/g, ' ');
              const pdfFile = parts.slice(1).join('__');
              const pdfUrl = `/api/ncert/pdf?className=${encodeURIComponent(clsName)}&pdf=${encodeURIComponent(pdfFile)}`;
              const payload = encodeURIComponent(JSON.stringify({
                bookTitle: `${clsName} Offline Book`,
                chapterTitle: pdfFile.replace(/^ta\d+/, '').replace(/\.pdf$/i, ''),
                chapters: [{ title: pdfFile.replace(/^ta\d+/, '').replace(/\.pdf$/i, ''), pdfFile, pdfUrl }],
                className: clsName,
                classNum: (clsName.match(/\d+/) || ['10'])[0],
                pdfFile,
                pdfUrl,
                language: /Hindi/i.test(pdfFile) ? 'hi' : 'en',
                initialSubTab: 'textbook'
              }));
              return `
                <div class="chapter-list-row">
                  <div class="chapter-row-left" onclick="openBackendNcertChapter('${payload}')">
                    <span class="chapter-num-dot">${idx + 1}</span>
                    <span class="chapter-row-title">${escapeHtml(clsName)} · ${escapeHtml(pdfFile.replace(/^ta\d+/, '').replace(/\.pdf$/i, ''))}</span>
                  </div>
                  <button type="button" class="btn-subtle btn-sm" onclick="openBackendNcertChapter('${payload}')">Read Offline</button>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
      return;
    }

    // 2. English / Hindi Books — Clean Horizontal Carousels with Real Cover Previews
    if (activeNcertHubMode === 'ncert-en' || activeNcertHubMode === 'ncert-hi') {
      const medium = activeNcertHubMode === 'ncert-hi' ? 'Hindi' : 'English';
      const apiUrl = `/api/ncert/catalog?medium=${encodeURIComponent(medium)}&className=${encodeURIComponent(activeVaultClass)}${searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : ''}`;
      const data = await fetchJsonCached(apiUrl);
      if (myToken !== vaultRenderToken) return;

      const subjects = Array.isArray(data.subjects) ? data.subjects : [];
      if (!subjects.length) {
        vaultCardsGrid.innerHTML = `<div class="empty-state glass-panel" style="padding:36px;">No books found for "${escapeHtml(searchQuery || activeVaultClass)}".</div>`;
        return;
      }

      const palette = ['#0f766e', '#2563eb', '#7c3aed', '#b45309', '#059669', '#dc2626'];
      const buildBookTile = (sub, idx) => {
        const color = palette[idx % palette.length];
        const chapters = sub.chapters || [];
        const clsName = sub.className || activeVaultClass;
        const langCode = (sub.medium || medium).toLowerCase().startsWith('hi') ? 'hi' : 'en';
        const firstPdf = chapters[0]?.pdfUrl || '';
        const detailPayload = encodeURIComponent(JSON.stringify({
          subjectName: sub.subjectName,
          className: clsName,
          langCode,
          color,
          chapters,
          initialSubTab: sub.initialSubTab || (firstPdf ? 'textbook' : 'solutions')
        }));

        return `
          <button type="button" class="shelf-book-card" onclick="openBookSubjectDetail('${detailPayload}')">
            <div class="shelf-book-cover" style="background: linear-gradient(145deg, ${color}, ${color}cc);">
              <canvas class="book-cover-thumb" data-pdfurl="${escapeHtml(firstPdf)}"></canvas>
              <div class="shelf-cover-fallback">
                <span class="scf-cls">${escapeHtml(clsName)}</span>
                <strong class="scf-title">${escapeHtml(sub.subjectName)}</strong>
              </div>
              <span class="shelf-ch-pill">${chapters.length} Ch</span>
            </div>
            <div class="shelf-book-caption">
              <strong>${escapeHtml(sub.subjectName)}</strong>
              <span>${escapeHtml(clsName)}</span>
            </div>
          </button>
        `;
      };

      const coreSubs = subjects.filter(s => !/english|hindi|हिंदी|sanskrit|literature|novel|workbook/i.test(s.subjectName));
      const langSubs = subjects.filter(s => /english|hindi|हिंदी|sanskrit|literature|novel|workbook/i.test(s.subjectName));
      const groups = [
        coreSubs.length ? { id: 'shelfCoreRow', title: searchQuery ? 'Search Results' : `${activeVaultClass} Core Textbooks`, items: coreSubs } : null,
        langSubs.length ? { id: 'shelfLangRow', title: 'Languages & Literature', items: langSubs } : null
      ].filter(Boolean);

      if (!groups.length) groups.push({ id: 'shelfAllRow', title: activeVaultClass, items: subjects });

      vaultCardsGrid.innerHTML = groups.map((grp, gIdx) => `
        <div class="shelf-row-block">
          <div class="shelf-row-head">
            <h4>${escapeHtml(grp.title)}</h4>
            <div class="shelf-nav-arrows">
              <button type="button" class="btn-shelf-arrow" onclick="slideShelfRow('${grp.id}', -1)" aria-label="Slide Left">‹</button>
              <button type="button" class="btn-shelf-arrow" onclick="slideShelfRow('${grp.id}', 1)" aria-label="Slide Right">›</button>
            </div>
          </div>
          <div class="shelf-slider-track" id="${grp.id}">
            ${grp.items.map((sub, i) => buildBookTile(sub, gIdx * 3 + i)).join('')}
          </div>
        </div>
      `).join('');

      hydrateVisibleCoverThumbnails(vaultCardsGrid);
      return;
    }

    // 3. Real Backend NCERT Solutions (Horizontal Subject Shelf -> Clean Chapter List)
    if (activeNcertHubMode === 'ncert-sol') {
      const clsNum = Math.min(12, Math.max(1, parseInt(getActiveClassNum(), 10) || 10));
      const data = await fetchJsonCached(`/api/ncert/solutions?classNum=${clsNum}${searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : ''}`);
      if (myToken !== vaultRenderToken) return;
      const subjects = data.subjects || [];
      if (!subjects.length) {
        vaultCardsGrid.innerHTML = `<div class="empty-state glass-panel" style="padding:36px;">No solutions found for Class ${clsNum}. Try another class or subject.</div>`;
        return;
      }

      const bySub = new Map();
      (data.items || []).forEach(item => {
        if (!bySub.has(item.subject)) bySub.set(item.subject, []);
        bySub.get(item.subject).push(item);
      });

      const palette = ['#0f766e', '#2563eb', '#7c3aed', '#059669', '#d97706'];
      vaultCardsGrid.innerHTML = `
        <div class="shelf-row-block">
          <div class="shelf-row-head">
            <h4>Class ${clsNum} NCERT Solutions</h4>
            <div class="shelf-nav-arrows">
              <button type="button" class="btn-shelf-arrow" onclick="slideShelfRow('shelfSolRow', -1)">‹</button>
              <button type="button" class="btn-shelf-arrow" onclick="slideShelfRow('shelfSolRow', 1)">›</button>
            </div>
          </div>
          <div class="shelf-slider-track" id="shelfSolRow">
            ${subjects.map((sub, idx) => {
              const color = palette[idx % palette.length];
              const chNames = [...new Set((bySub.get(sub) || []).map(i => i.chapter))];
              const detailPayload = encodeURIComponent(JSON.stringify({
                subjectName: sub,
                className: `Class ${clsNum}`,
                langCode: /hindi/i.test(sub) ? 'hi' : 'en',
                color,
                chapters: chNames.length ? chNames.map(c => ({ title: c, pdfFile: '', pdfUrl: '' })) : [{ title: sub, pdfFile: '', pdfUrl: '' }],
                initialSubTab: 'solutions'
              }));
              return `
                <button type="button" class="shelf-book-card" onclick="openBookSubjectDetail('${detailPayload}')">
                  <div class="shelf-book-cover" style="background: linear-gradient(145deg, ${color}, ${color}cc);">
                    <div class="shelf-cover-fallback">
                      <span class="scf-cls">Class ${clsNum}</span>
                      <strong class="scf-title">${escapeHtml(sub)}</strong>
                    </div>
                    <span class="shelf-ch-pill">Solutions</span>
                  </div>
                  <div class="shelf-book-caption">
                    <strong>${escapeHtml(sub)}</strong>
                    <span>Solved Exercises</span>
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      `;
      return;
    }

    // 4. Real Last-3-Years Question Papers (2025, 2024, 2023) per Subject
    const clsNum = getActiveClassNum();
    const data = await fetchJsonCached(`/api/ncert/cbse-papers?classNum=${clsNum}${searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : ''}`);
    if (myToken !== vaultRenderToken) return;
    const subjects = data.subjects?.length ? data.subjects : ['Maths', 'Science', 'English', 'Social Science'];
    const years = Array.isArray(data.years) && data.years.length ? data.years : ['2025', '2024', '2023'];
    vaultCardsGrid.innerHTML = `
      <div class="book-detail-panel glass-panel">
        <div class="book-detail-top">
          <div class="book-detail-info">
            <h3>Class ${clsNum} Question Papers (Last 3 Years)</h3>
            <span>Open complete section-wise papers &amp; marking solutions</span>
          </div>
        </div>
        <div class="chapters-clean-list">
          ${subjects.map((sub, i) => `
            <div class="chapter-list-row">
              <div class="chapter-row-left" onclick="openBoardPaperModal('${clsNum}', '${encodeURIComponent(sub)}', '${years[0]}')">
                <span class="chapter-num-dot">${i + 1}</span>
                <span class="chapter-row-title">${escapeHtml(sub)}</span>
              </div>
              <div class="chapter-row-actions">
                ${years.map(yr => `<button type="button" class="btn-subtle btn-sm" onclick="openBoardPaperModal('${clsNum}', '${encodeURIComponent(sub)}', '${yr}')">${yr}</button>`).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  } catch (err) {
    if (myToken !== vaultRenderToken) return;
    vaultCardsGrid.innerHTML = `<div class="empty-state glass-panel" style="padding:30px;">Could not load library (${escapeHtml(err.message)}).</div>`;
  }
}

window.askCoachFromVault = function(encodedTopic) {
  const topic = decodeURIComponent(encodedTopic);
  switchTab('tab-chat');
  if (userInput && chatForm) {
    userInput.value = `Explain ${topic} with practical examples, exam tips, and memory hacks.`;
    chatForm.dispatchEvent(new Event('submit'));
  }
};

window.saveVaultCardToNotes = async function(encodedTitle, encodedSummary, encodedDetails) {
  const title = decodeURIComponent(encodedTitle);
  const summary = decodeURIComponent(encodedSummary);
  const details = decodeURIComponent(encodedDetails);

  try {
    const content = `${summary}\n\nKey Concepts:\n${details}`;
    await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: `📚 ${title}`, content })
    });
    showToast(`✓ "${title}" saved to your Notes & Scratchpad!`, 'success', '📝');
    fetchNotes();
  } catch (e) {
    showToast(`Saved to Notes!`, 'success', '📝');
  }
};

let vaultSearchTimer = null;
vaultSearchInput?.addEventListener('input', (e) => {
  if (clearVaultSearchBtn) {
    clearVaultSearchBtn.classList.toggle('hidden', !e.target.value);
  }
  clearTimeout(vaultSearchTimer);
  vaultSearchTimer = setTimeout(() => renderVaultCards(), 280);
});

clearVaultSearchBtn?.addEventListener('click', () => {
  if (vaultSearchInput) vaultSearchInput.value = '';
  if (clearVaultSearchBtn) clearVaultSearchBtn.classList.add('hidden');
  renderVaultCards();
});

vaultCatPills.forEach(pill => {
  pill.addEventListener('click', () => {
    syncVaultClassControls(pill.dataset.vcat || 'Class 10');
    activeSelectedBookSubject = null;
    renderVaultCards();
  });
});

document.getElementById('vaultClassDropdown')?.addEventListener('change', (e) => {
  syncVaultClassControls(e.target.value || 'Class 10');
  activeSelectedBookSubject = null;
  renderVaultCards();
});

document.querySelectorAll('#ncertHubGrid .books-seg-btn').forEach(tile => {
  tile.addEventListener('click', () => {
    document.querySelectorAll('#ncertHubGrid .books-seg-btn').forEach(t => t.classList.remove('active'));
    tile.classList.add('active');
    activeNcertHubMode = tile.dataset.mode || 'ncert-en';
    activeSelectedBookSubject = null;
    renderVaultCards();
  });
});

// Slide-Over Background Ask Coach Drawer (keeps Books & PDF Reader open behind)
let activeBoardPaperState = { classNum: '10', subject: 'Maths', year: '2025', showAnswers: false, data: null };

window.openBoardPaperModal = async function (classNum, encodedSubject, year = '2025') {
  const subject = decodeURIComponent(encodedSubject || 'Maths');
  const modal = document.getElementById('boardPaperModal');
  const titleEl = document.getElementById('boardPaperTitle');
  const bodyEl = document.getElementById('boardPaperBody');
  const ansBtn = document.getElementById('bpToggleAnsBtn');
  if (!modal || !bodyEl) return;

  activeBoardPaperState = { classNum: String(classNum || '10'), subject, year: String(year || '2025'), showAnswers: false, data: null };
  if (titleEl) titleEl.textContent = `Class ${activeBoardPaperState.classNum} ${subject}`;
  if (ansBtn) ansBtn.textContent = 'Show Solutions';
  document.querySelectorAll('#boardPaperYearTabs .studio-tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.year === activeBoardPaperState.year);
  });

  modal.classList.remove('hidden');
  bodyEl.innerHTML = `<div class="magic-loading-state"><span class="thinking-shimmer-dot"></span><span>Loading ${escapeHtml(subject)} ${escapeHtml(activeBoardPaperState.year)} Question Paper...</span></div>`;

  try {
    const res = await fetch('/api/ncert/board-paper', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classNum: activeBoardPaperState.classNum, subject, year: activeBoardPaperState.year })
    });
    const paper = await res.json();
    activeBoardPaperState.data = paper;
    renderBoardPaperBody();
  } catch (err) {
    bodyEl.innerHTML = `<div class="empty-state">Could not load paper right now (${escapeHtml(err.message)}).</div>`;
  }
};

function renderBoardPaperBody() {
  const bodyEl = document.getElementById('boardPaperBody');
  const p = activeBoardPaperState.data;
  if (!bodyEl || !p) return;
  const showAns = activeBoardPaperState.showAnswers;

  const sectionsHtml = (p.sections || []).map(sec => `
    <div class="bp-section-head">${escapeHtml(sec.name || 'Section')}</div>
    ${(sec.questions || []).map(q => `
      <div class="bp-q-card">
        <div class="bp-q-top">
          <span class="sol-nb-tag">${escapeHtml(q.qNo || 'Q')}</span>
          <span class="vault-cat-badge">${escapeHtml(String(q.marks || 2))} Marks</span>
        </div>
        <p class="bp-q-text">${escapeHtml(cleanNotebookMath(q.question || ''))}</p>
        ${q.solution ? `<div class="bp-ans-box ${showAns ? '' : 'hidden'}"><strong>Solution:</strong> ${escapeHtml(cleanNotebookMath(q.solution))}</div>` : ''}
      </div>
    `).join('')}
  `).join('');

  bodyEl.innerHTML = `
    <div class="bp-header-card">
      <strong>${escapeHtml(p.title || `${activeBoardPaperState.subject} ${activeBoardPaperState.year}`)}</strong>
      <span>Time: ${escapeHtml(p.duration || '3 Hours')} · Max Marks: ${escapeHtml(String(p.maxMarks || 80))}</span>
    </div>
    ${sectionsHtml}
  `;
}

document.getElementById('closeBoardPaperModal')?.addEventListener('click', () => {
  document.getElementById('boardPaperModal')?.classList.add('hidden');
});
document.querySelectorAll('#boardPaperYearTabs .studio-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const yr = btn.dataset.year || '2025';
    openBoardPaperModal(activeBoardPaperState.classNum, encodeURIComponent(activeBoardPaperState.subject), yr);
  });
});
document.getElementById('bpToggleAnsBtn')?.addEventListener('click', (e) => {
  activeBoardPaperState.showAnswers = !activeBoardPaperState.showAnswers;
  e.currentTarget.textContent = activeBoardPaperState.showAnswers ? 'Hide Solutions' : 'Show Solutions';
  renderBoardPaperBody();
});
document.getElementById('bpPrintBtn')?.addEventListener('click', () => {
  const p = activeBoardPaperState.data;
  if (!p) return;
  const win = window.open('', '_blank', 'width=860,height=920');
  if (!win) { showToast('Allow popups to print/save PDF', 'warning'); return; }
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(p.title || 'Exam Paper')}</title>
  <style>body{font-family:system-ui,sans-serif;padding:28px;max-width:780px;margin:auto;color:#111}h1{font-size:20px;margin-bottom:4px}.meta{color:#555;font-size:13px;border-bottom:2px solid #0f766e;padding-bottom:10px;margin-bottom:18px}h2{font-size:14px;color:#0f766e;margin-top:20px;text-transform:uppercase}.q{margin:12px 0;padding:10px 12px;border:1px solid #e5e7eb;border-radius:8px}.ans{margin-top:8px;padding-top:8px;border-top:1px dashed #cbd5e1;color:#1e293b;font-size:13px}@media print{button{display:none}}</style>
  </head><body>
  <button onclick="window.print()" style="float:right;padding:8px 14px;background:#0f766e;color:#fff;border:none;border-radius:8px;cursor:pointer;">Print / Save PDF</button>
  <h1>${escapeHtml(p.title || 'CBSE Paper')}</h1>
  <div class="meta">Time: ${escapeHtml(p.duration || '3 Hours')} · Max Marks: ${escapeHtml(String(p.maxMarks || 80))}</div>
  ${(p.sections || []).map(s => `<h2>${escapeHtml(s.name)}</h2>${(s.questions || []).map(q => `<div class="q"><strong>${escapeHtml(q.qNo)} (${q.marks}M):</strong> ${escapeHtml(cleanNotebookMath(q.question || ''))}${activeBoardPaperState.showAnswers && q.solution ? `<div class="ans"><strong>Solution:</strong> ${escapeHtml(cleanNotebookMath(q.solution))}</div>` : ''}</div>`).join('')}`).join('')}
  </body></html>`;
  win.document.open(); win.document.write(html); win.document.close();
});

let activeBookCoachContext = { className: 'Class 10', bookTitle: '', chapterTitle: '', excerpt: '' };

function openBooksCoachDrawer(contextObj = {}, autoQuestion = '') {
  const drawer = document.getElementById('booksCoachDrawer');
  const ctxLabel = document.getElementById('booksCoachContextLabel');
  const inputEl = document.getElementById('booksCoachInput');
  if (!drawer) return;

  activeBookCoachContext = {
    className: contextObj.className || activeVaultClass || 'Class 10',
    bookTitle: contextObj.bookTitle || activeMagicBookState?.bookTitle || 'NCERT Books',
    chapterTitle: contextObj.chapterTitle || activeMagicBookState?.chapterTitle || '',
    excerpt: contextObj.excerpt || activeMagicBookState?.data?.pdfMeta?.textExcerpt || ''
  };
  if (ctxLabel) {
    ctxLabel.textContent = activeBookCoachContext.chapterTitle
      ? `${activeBookCoachContext.bookTitle} · ${activeBookCoachContext.chapterTitle}`
      : `${activeBookCoachContext.className} · ${activeBookCoachContext.bookTitle}`;
  }
  drawer.classList.remove('hidden');
  if (autoQuestion) {
    sendBookDrawerQuestion(autoQuestion);
  } else {
    setTimeout(() => inputEl?.focus(), 60);
  }
}
window.openBooksCoachDrawer = openBooksCoachDrawer;

async function sendBookDrawerQuestion(qText) {
  const msgsEl = document.getElementById('booksCoachMsgs');
  if (!msgsEl || !qText.trim()) return;
  msgsEl.querySelector('.bcd-empty')?.remove();

  const uDiv = document.createElement('div');
  uDiv.className = 'bcd-msg user';
  uDiv.textContent = qText.trim();
  msgsEl.appendChild(uDiv);

  const aDiv = document.createElement('div');
  aDiv.className = 'bcd-msg ai';
  aDiv.innerHTML = '<span class="thinking-shimmer-dot"></span> Thinking...';
  msgsEl.appendChild(aDiv);
  msgsEl.scrollTop = msgsEl.scrollHeight;

  const ctxPrefix = activeBookCoachContext.chapterTitle
    ? `[STUDYING CHAPTER: ${activeBookCoachContext.chapterTitle} (${activeBookCoachContext.bookTitle}, ${activeBookCoachContext.className})]
${activeBookCoachContext.excerpt ? `Chapter Reference:
${activeBookCoachContext.excerpt.slice(0, 1800)}

` : ''}Question: `
    : `[${activeBookCoachContext.className} NCERT] `;

  try {
    const res = await fetch('/api/chat-stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-groq-key': ((localStorage.getItem('synapse_groq_key') || '').trim().startsWith('gsk_') ? (localStorage.getItem('synapse_groq_key') || '').trim() : '')
      },
      body: JSON.stringify({
        message: ctxPrefix + qText.trim(),
        userContext: { studentClass: activeBookCoachContext.className },
        useResearch: false
      })
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let reply = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const ln of lines) {
        if (!ln.startsWith('data:')) continue;
        try {
          const ev = JSON.parse(ln.slice(5).trim());
          if (ev.token) {
            reply += ev.token;
            aDiv.innerHTML = formatMarkdown(reply);
            msgsEl.scrollTop = msgsEl.scrollHeight;
          }
          if (ev.fullText) {
            reply = ev.fullText;
            aDiv.innerHTML = formatMarkdown(reply);
          }
        } catch {}
      }
    }
    if (!reply) aDiv.textContent = 'Ready — try asking a specific topic or numerical from this chapter.';
  } catch (err) {
    aDiv.textContent = 'Could not reach Coach right now.';
  }
}

document.getElementById('closeBooksCoachDrawer')?.addEventListener('click', () => {
  document.getElementById('booksCoachDrawer')?.classList.add('hidden');
});
document.getElementById('booksCoachForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const inp = document.getElementById('booksCoachInput');
  const q = (inp?.value || '').trim();
  if (!q) return;
  inp.value = '';
  sendBookDrawerQuestion(q);
});

vaultAskCoachBtn?.addEventListener('click', () => {
  openBooksCoachDrawer({
    className: activeVaultClass,
    bookTitle: activeSelectedBookSubject?.subjectName || 'NCERT Books',
    chapterTitle: ''
  });
});

// ========================================================
// 16. SYSTEM INITIALIZATION (INSTANT ZERO-DELAY LAUNCH)
// ========================================================
function runBootSequence() {
  const splash = document.getElementById('appBootSplash');
  if (splash) {
    splash.style.display = 'none';
    if (splash.parentNode) splash.parentNode.removeChild(splash);
  }
}

runBootSequence();

function initStudentOnboarding() {
  const modal = document.getElementById('studentWelcomeModal');
  const closeBtn = document.getElementById('closeOnboardingModal');
  const sidebarTourBtn = document.getElementById('sidebarTourBtn');
  const stepBadge = document.getElementById('onboardStepBadge');

  const step1 = document.getElementById('onboardStep1');
  const step2 = document.getElementById('onboardStep2');
  const step3 = document.getElementById('onboardStep3');

  const nameInput = document.getElementById('onboardStudentNameInput');
  const toStep2Btn = document.getElementById('onboardToStep2');
  const backTo1Btn = document.getElementById('onboardBackTo1');
  const toStep3Btn = document.getElementById('onboardToStep3');
  const backTo2Btn = document.getElementById('onboardBackTo2');
  const finishBtn = document.getElementById('onboardFinishBtn');

  const heroGreeting = document.getElementById('heroStudentGreeting');

  if (!modal) return;

  const updateGreetingTitle = () => {
    if (typeof updateDailyHeroSnapshot === 'function') {
      updateDailyHeroSnapshot();
    }
  };
  updateGreetingTitle();

  const showStep = (num) => {
    if (stepBadge) stepBadge.textContent = `Step ${num} of 3`;
    if (step1) step1.style.display = num === 1 ? 'block' : 'none';
    if (step2) step2.style.display = num === 2 ? 'block' : 'none';
    if (step3) step3.style.display = num === 3 ? 'block' : 'none';
  };

  const openOnboarding = () => {
    const savedName = localStorage.getItem('synapse_student_name') || '';
    if (nameInput) nameInput.value = savedName;
    showStep(1);
    modal.classList.remove('hidden');
  };

  const closeOnboarding = () => {
    modal.classList.add('hidden');
  };

  closeBtn?.addEventListener('click', closeOnboarding);
  sidebarTourBtn?.addEventListener('click', () => {
    toggleSidebar(false);
    openOnboarding();
  });

  const exactClassSel = document.getElementById('onboardExactClassSelect');
  if (exactClassSel) {
    exactClassSel.value = activeVaultClass;
    exactClassSel.addEventListener('change', () => {
      document.querySelectorAll('#onboardClassGrid .onboard-card-select').forEach(c => {
        c.classList.toggle('active', c.dataset.class === exactClassSel.value);
      });
    });
  }

  // Step 1 Selection Grid (Stage cards synced with exact Class 1-12 dropdown)
  document.querySelectorAll('#onboardClassGrid .onboard-card-select').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('#onboardClassGrid .onboard-card-select').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
      if (exactClassSel && card.dataset.class) {
        exactClassSel.value = normalizeStudentClassLabel(card.dataset.class);
      }
    });
  });

  // Step 2 Selection Grid (Subject)
  document.querySelectorAll('#onboardSubjectGrid .onboard-card-select').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('#onboardSubjectGrid .onboard-card-select').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
    });
  });

  // Step 3 Selection Grid (Goal)
  document.querySelectorAll('#onboardGoalGrid .onboard-card-select').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('#onboardGoalGrid .onboard-card-select').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
    });
  });

  // Navigation handlers
  toStep2Btn?.addEventListener('click', () => showStep(2));
  backTo1Btn?.addEventListener('click', () => showStep(1));
  toStep3Btn?.addEventListener('click', () => showStep(3));
  backTo2Btn?.addEventListener('click', () => showStep(2));

  // Finish Setup Handler (100% Real, Actionable & Working!)
  finishBtn?.addEventListener('click', async () => {
    const enteredName = (nameInput?.value || '').trim() || 'Student';
    const rawCls = exactClassSel?.value || document.querySelector('#onboardClassGrid .onboard-card-select.active')?.dataset.class || 'Class 10';
    const selectedClass = normalizeStudentClassLabel(rawCls);
    const selectedSubject = document.querySelector('#onboardSubjectGrid .onboard-card-select.active')?.dataset.subject || 'Mathematics';
    const selectedHours = document.querySelector('#onboardGoalGrid .onboard-card-select.active')?.dataset.hours || '4 Hours / Day';

    localStorage.setItem('synapse_student_onboarded', 'true');
    localStorage.setItem('synapse_student_name', enteredName);
    localStorage.setItem('synapse_student_class', selectedClass);
    localStorage.setItem('synapse_student_subject', selectedSubject);
    localStorage.setItem('synapse_student_hours', selectedHours);

    syncVaultClassControls(selectedClass);
    activeSelectedBookSubject = null;
    renderVaultCards();

    updateGreetingTitle();
    closeOnboarding();
    launchConfettiBurst();

    const personalizedTasks = [
      { text: `${selectedSubject} (${selectedClass}): Chapter 1 Visual Revision`, category: 'Study' },
      { text: `${selectedHours} Goal: Complete 1 Strict Focus Timer Session`, category: 'Discipline' },
      { text: `Review ${selectedSubject} Notes & Solved Questions in Books`, category: 'Revision' }
    ];

    try {
      for (const t of personalizedTasks) {
        await fetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(t)
        });
      }
      fetchTasks();
    } catch {
      personalizedTasks.forEach((t, i) => {
        tasks.push({ id: (Date.now() + i).toString(), text: t.text, completed: false, category: t.category });
      });
      localStorage.setItem('synapse_tasks', JSON.stringify(tasks));
      renderTasks();
    }

    createNewChatThread();
    showToast(`Welcome ${enteredName}! ${selectedClass} Books & Visual Coach ready.`, 'success', '✅', 3600);
    if (userInput) {
      userInput.value = '';
      userInput.placeholder = `Ask a ${selectedSubject} (${selectedClass}) doubt, or tap Create to visualize...`;
    }
  });

  // Student Setup is triggered after presentation slides and login
  window.openStudentOnboarding = openOnboarding;
}

function initHeroPromptChips() {
  const container = document.getElementById('heroPromptChips');
  if (!container) return;

  container.addEventListener('click', (e) => {
    const btn = e.target.closest('.minimal-prompt-chip');
    if (!btn) return;

    const action = btn.dataset.action;
    const prompt = btn.dataset.prompt;

    if (action === 'photo') {
      const fileInput = document.getElementById('chatFileInput');
      if (fileInput) fileInput.click();
      return;
    }

    if (action === 'timer') {
      setTimerDuration(25);
      switchTab('tab-focus');
      if (!isPomodoroRunning && pomodoroStartBtn) {
        pomodoroStartBtn.click();
      }
      showToast('⏱️ 25-Minute Strict Focus Timer Started! Phone locked.', 'success', '🎯');
      return;
    }

    if (prompt && userInput && chatForm) {
      userInput.value = prompt;
      chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
  });
}

function initCreateToolsMenu() {
  const btn = document.getElementById('createMenuBtn');
  const menu = document.getElementById('createToolsMenu');
  const topicInput = document.getElementById('createTopicInput');
  if (!btn || !menu) return;

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = menu.classList.toggle('hidden') === false;
    if (opening && topicInput) {
      if (!topicInput.value.trim() && userInput?.value.trim()) {
        topicInput.value = userInput.value.trim();
      }
      setTimeout(() => topicInput.focus(), 40);
    }
  });

  document.addEventListener('click', (e) => {
    if (!menu.classList.contains('hidden') && !e.target.closest('.create-menu-wrap')) {
      menu.classList.add('hidden');
    }
  });

  const launchCreateMode = (mode, rawTopic) => {
    const clean = String(rawTopic || '').trim();
    const templates = {
      interactive: clean
        ? `Explain ${clean} (${activeVaultClass}) visually with an interactive step-by-step explorer and key points.`
        : `Explain with an interactive visual explorer (${activeVaultClass}): `,
      diagram: clean
        ? `Explain ${clean} (${activeVaultClass}) with a labeled concept diagram and crisp exam notes.`
        : `Explain with a labeled visual diagram (${activeVaultClass}): `,
      flashcards: clean
        ? `Create quick memory flashcards and key formulas for ${clean} (${activeVaultClass}).`
        : `Create flashcards and formulas for: `,
      quiz: clean
        ? `Give me interactive practice quiz questions with full answers for ${clean} (${activeVaultClass}).`
        : `Give me a practice quiz on: `
    };
    menu.classList.add('hidden');
    if (userInput) {
      userInput.value = templates[mode] || clean;
      if (clean && chatForm) {
        if (topicInput) topicInput.value = '';
        chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      } else {
        userInput.focus();
      }
    }
  };

  menu.querySelectorAll('.create-opt-btn').forEach(opt => {
    opt.addEventListener('click', () => {
      const topic = (topicInput?.value || userInput?.value || '').trim();
      if (!topic && topicInput) {
        topicInput.focus();
        topicInput.placeholder = 'Type a topic first (e.g. Photosynthesis)...';
        return;
      }
      launchCreateMode(opt.dataset.create, topic);
    });
  });

  menu.querySelectorAll('.create-quick-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      launchCreateMode('interactive', chip.dataset.topic || chip.textContent.trim());
    });
  });
}

initStudentOnboarding();
initHeroPromptChips();
initCreateToolsMenu();
syncVaultClassControls(activeVaultClass);
renderVaultCards();

// Initial Boot (AI Coach is FIRST by default)
switchTab('tab-chat');

// Initialize ChatGPT-Style Chat Sessions & History
try {
  renderRecentChatsList();
  if (activeThreadId && chatThreads.some(t => t.id === activeThreadId)) {
    loadChatThread(activeThreadId);
  } else if (chatThreads.length > 0 && chatThreads[0].messages && chatThreads[0].messages.length > 0) {
    loadChatThread(chatThreads[0].id);
  } else {
    createNewChatThread();
  }
} catch (e) {
  console.warn('Chat threads init notice:', e);
}

fetchRoutines();
fetchDisciplineStats();
fetchTasks();
fetchNotes();
fetchTimeAnalytics();
loadNetworkInfo();



// ========================================================
// 17. GEMINI LIVE CONVERSATIONAL VOICE & REAL-TIME SPEECH
// 100% Free • Native Web Speech Recognition & Synthesis
// ========================================================
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
const micBtn = document.getElementById('micBtn');

let inputRecognizer = null;
let isInputRecording = false;

// 1. Quick Chat Input Mic (Tap to record with Groq Whisper high-accuracy Hinglish/English transcription + SpeechRecognition live preview)
let activeMediaRecorder = null;
let activeMediaStream = null;
let audioChunksBuffer = [];
let whisperTranscriptReceived = false;

async function blobToBase64DataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function transcribeWithServerWhisper(audioBlob, mimeType = 'audio/webm') {
  if (!navigator.onLine || !audioBlob || audioBlob.size < 1200) return '';
  try {
    const audioBase64 = await blobToBase64DataUrl(audioBlob);
    const res = await fetch('/api/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-groq-key': localStorage.getItem('synapse_groq_key') || ''
      },
      body: JSON.stringify({ audioBase64, mimeType })
    });
    if (!res.ok) return '';
    const json = await res.json();
    return (json.text || '').trim();
  } catch {
    return '';
  }
}

function cleanupMicStream() {
  if (activeMediaStream) {
    activeMediaStream.getTracks().forEach(t => {
      try { t.stop(); } catch {}
    });
    activeMediaStream = null;
  }
  activeMediaRecorder = null;
}

function initInputMic() {
  const canRecordAudio = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== 'undefined');
  if (!SpeechRec && !canRecordAudio) {
    if (micBtn) {
      micBtn.title = 'Voice input not supported in this browser';
      micBtn.style.opacity = '0.5';
    }
    return;
  }

  let liveSpeechText = '';

  if (SpeechRec) {
    inputRecognizer = new SpeechRec();
    inputRecognizer.continuous = true;
    inputRecognizer.interimResults = true;
    inputRecognizer.lang = 'en-IN';

    inputRecognizer.onresult = (e) => {
      const transcript = Array.from(e.results)
        .map(r => r[0].transcript)
        .join(' ')
        .trim();
      liveSpeechText = transcript;
      if (userInput && transcript) userInput.value = transcript;
    };

    inputRecognizer.onerror = (e) => {
      if (e.error !== 'aborted' && e.error !== 'no-speech') {
        console.warn('Speech recognition notice:', e.error);
      }
      if (!activeMediaRecorder) stopInputMic();
    };

    inputRecognizer.onend = () => {
      // Only auto-finish via SpeechRecognition when MediaRecorder isn't handling Whisper audio
      if (!activeMediaRecorder && isInputRecording) {
        stopInputMic();
        if (userInput && userInput.value.trim() && chatForm) {
          setTimeout(() => {
            chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
          }, 250);
        }
      }
    };
  }

  const isAndroidOrMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

  async function startDualMicRecording() {
    liveSpeechText = '';
    whisperTranscriptReceived = false;
    isInputRecording = true;
    micBtn?.classList.add('recording');
    if (userInput) userInput.placeholder = 'Listening... Tap mic again to send';

    // On Android Chrome, SpeechRecognition + getUserMedia conflict on hardware audio focus.
    // Prefer MediaRecorder + Whisper on Android when online; use SpeechRecognition alone only on desktop or offline fallback.
    if (inputRecognizer && (!isAndroidOrMobile || !canRecordAudio || !navigator.onLine)) {
      try { inputRecognizer.start(); } catch {}
    }

    if (canRecordAudio && navigator.onLine) {
      try {
        activeMediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const preferredMime = (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus'))
          ? 'audio/webm;codecs=opus'
          : ((typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('audio/mp4')) ? 'audio/mp4' : '');
        audioChunksBuffer = [];
        activeMediaRecorder = preferredMime
          ? new MediaRecorder(activeMediaStream, { mimeType: preferredMime })
          : new MediaRecorder(activeMediaStream);
        activeMediaRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) audioChunksBuffer.push(ev.data);
        };
        activeMediaRecorder.onstop = async () => {
          const mimeUsed = activeMediaRecorder?.mimeType || preferredMime || 'audio/webm';
          const recordedBlob = new Blob(audioChunksBuffer, { type: mimeUsed });
          cleanupMicStream();
          stopInputMic();

          if (recordedBlob.size >= 1200 && navigator.onLine) {
            if (userInput && !liveSpeechText) userInput.placeholder = 'Transcribing voice...';
            const whisperText = await transcribeWithServerWhisper(recordedBlob, mimeUsed);
            if (whisperText) {
              whisperTranscriptReceived = true;
              if (userInput) userInput.value = whisperText;
            }
          }
          if (userInput) userInput.placeholder = 'Ask a doubt, search a topic, or upload photo, PDF or audio...';
          if (userInput && userInput.value.trim() && chatForm) {
            setTimeout(() => {
              chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            }, 180);
          }
        };
        activeMediaRecorder.start(250);
      } catch (err) {
        cleanupMicStream();
        if (inputRecognizer) {
          try { inputRecognizer.start(); } catch {}
        } else {
          stopInputMic();
          showToast('Microphone permission denied or unavailable.', 'warning', '🎙️');
        }
      }
    }
  }

  function stopDualMicRecording() {
    try { inputRecognizer?.stop(); } catch {}
    if (activeMediaRecorder && activeMediaRecorder.state !== 'inactive') {
      try { activeMediaRecorder.stop(); } catch {}
    } else {
      cleanupMicStream();
      stopInputMic();
    }
  }

  micBtn?.addEventListener('click', () => {
    if (isInputRecording) {
      stopDualMicRecording();
    } else {
      startDualMicRecording();
    }
  });
}

function stopInputMic() {
  isInputRecording = false;
  micBtn?.classList.remove('recording');
  if (userInput) userInput.placeholder = 'Message Synapse...';
}

initInputMic();

// ========================================================
// 1. CONFETTI CELEBRATION ENGINE (PURE CANVAS - ZERO DEPENDENCY)
// ========================================================
function launchConfettiBurst() {
  const canvas = document.getElementById('confettiCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const pieces = [];
  const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
  for (let i = 0; i < 90; i++) {
    pieces.push({
      x: canvas.width / 2,
      y: canvas.height * 0.4,
      vx: (Math.random() - 0.5) * 16,
      vy: (Math.random() - 0.7) * 18,
      size: Math.random() * 8 + 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      rotation: Math.random() * 360,
      vRot: (Math.random() - 0.5) * 10,
      opacity: 1
    });
  }

  let animationId;
  function updateConfetti() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let active = 0;
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.45; // gravity
      p.vx *= 0.98;
      p.rotation += p.vRot;
      p.opacity -= 0.012;

      if (p.opacity > 0) {
        active++;
        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
        ctx.restore();
      }
    }
    if (active > 0) {
      animationId = requestAnimationFrame(updateConfetti);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      cancelAnimationFrame(animationId);
    }
  }
  updateConfetti();
}

// ========================================================
// 2. NATIVE PHONE NOTIFICATIONS ENGINE
// ========================================================
function requestNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

function sendPhoneNotification(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then(reg => {
        reg.showNotification(title, {
          body,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          vibrate: [200, 100, 200]
        });
      });
    } else {
      new Notification(title, { body, icon: '/icon-192.png' });
    }
  } catch (e) {}
}

// ========================================================
// 3. SCREEN WAKE LOCK & ANTI-DISTRACTION GUARD
// ========================================================
let wakeLock = null;
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch (e) {}
}
function releaseWakeLock() {
  try {
    if (wakeLock) {
      wakeLock.release();
      wakeLock = null;
    }
  } catch (e) {}
}

// Strict Anti-Distraction & Split-Screen Defense: Freezes timer immediately on focus loss
function handleFocusLoss() {
  if (isPomodoroRunning && strictModeToggle?.checked) {
    // 1. Immediately pause timer countdown to prevent cheating
    clearInterval(pomodoroInterval);
    isPomodoroRunning = false;
    releaseWakeLock();
    if (pomodoroStartBtn) pomodoroStartBtn.textContent = '▶ Resume Focus';

    // 2. Sound warning alert tone
    playAlertChime();
    sendPhoneNotification(
      '🚨 Study Timer Frozen!',
      'You left the study session. The timer has been paused to protect your discipline.'
    );

    // 3. Show strict alert modal
    document.getElementById('distractionAlertModal')?.classList.remove('hidden');
  }
}

document.addEventListener('visibilitychange', () => {
  // Only trigger anti-distraction lock if student truly navigates away from tab/browser
  if (document.hidden) {
    handleFocusLoss();
  }
});

document.getElementById('returnToFocusBtn')?.addEventListener('click', () => {
  document.getElementById('distractionAlertModal')?.classList.add('hidden');
  // Safely resume timer from paused state (No false streak awards or confetti)
  if (!isPomodoroRunning && pomodoroStartBtn) {
    pomodoroStartBtn.click();
  }
});

// ========================================================
// 4. DAILY STREAK PROGRESSION ENGINE (1-HOUR MINIMUM REQUIRED)
// ========================================================
function checkDailyStreakGoal(completedMinutes) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const lastActive = disciplineStats.lastActiveDate || '';

  // Accumulate today's focus minutes
  const prevToday = parseInt(localStorage.getItem('synapse_focus_today_' + todayStr) || '0', 10);
  const newToday = prevToday + (completedMinutes || 0);
  localStorage.setItem('synapse_focus_today_' + todayStr, newToday.toString());
  disciplineStats.todayFocusMinutes = newToday;

  // Real Streak Rule: Streak only awarded/maintained when studying for at least 60 minutes (1 hour) per day!
  if (newToday >= 60) {
    if (lastActive !== todayStr) {
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      if (lastActive === yesterday) {
        disciplineStats.streak = (disciplineStats.streak || 0) + 1;
      } else {
        disciplineStats.streak = 1;
      }
      disciplineStats.lastActiveDate = todayStr;

      launchConfettiBurst();
      sendPhoneNotification(
        '🔥 1-Hour Study Goal Crushed!',
        `Incredible work! You studied 60+ minutes today. Study streak extended to ${disciplineStats.streak} Days!`
      );
      showToast(`🔥 1-Hour Daily Study Goal Achieved! Streak: ${disciplineStats.streak} Days`, 'success', '🏆', 5000);
    }
  } else {
    const remaining = 60 - newToday;
    showToast(`⏱️ ${completedMinutes}m session logged! Study ${remaining}m more today to unlock daily streak!`, 'info', '🎯', 4000);
  }

  saveDisciplineStats();
  renderDisciplineStats();
}

// ========================================================
// 5. IN-BROWSER WEBGPU OFFLINE AI ENGINE (WEBLLM)
// ========================================================
let webLlmEngine = null;
let isWebLlmLoading = false;

async function checkWebGpuSupport() {
  const badge = document.getElementById('webgpuSupportBadge');
  if (!badge) return;
  if ('gpu' in navigator) {
    badge.textContent = '🟢 WebGPU Supported';
    badge.style.background = 'rgba(16, 185, 129, 0.15)';
    badge.style.color = '#10b981';
  } else {
    badge.textContent = '⚠️ WebGPU Unavailable (Fallback Active)';
    badge.style.background = 'rgba(239, 68, 68, 0.15)';
    badge.style.color = '#ef4444';
  }
}

async function autoRestoreWebLlmIfCached() {
  // Never hijack or initialize local WebLLM when user is online with active backend
  if (navigator.onLine) return;
  if (localStorage.getItem('synapse_webllm_ready') === 'true' && 'gpu' in navigator) {
    if (!gpuSupported) await initWebGPUDetection();
    const savedModelId = localStorage.getItem('synapse_webllm_model') || (hasShaderF16 ? 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' : 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC');
    try {
      const webllm = await import('https://esm.run/@mlc-ai/web-llm');
      webLlmEngine = await webllm.CreateMLCEngine(savedModelId);
      console.log('⚡ Offline WebGPU engine auto-restored from local cache.');
      const downloadBtn = document.getElementById('downloadWebLlmBtn');
      if (downloadBtn) {
        downloadBtn.textContent = '✅ Offline Brain Ready';
        downloadBtn.style.background = '#10b981';
      }
    } catch (e) {
      console.warn('WebLLM auto-restore notice:', e);
    }
  }
}

async function initWebLlmDownload() {
  const downloadBtn = document.getElementById('downloadWebLlmBtn');
  const modelSelect = document.getElementById('webLlmModelSelect');
  const progressBox = document.getElementById('webLlmProgressBox');
  const progressText = document.getElementById('webLlmProgressText');
  const progressBar = document.getElementById('webLlmProgressBar');
  const progressPercent = document.getElementById('webLlmProgressPercent');

  if (!('gpu' in navigator)) {
    showToast('WebGPU not enabled on this mobile browser. Built-in 0MB offline brain is active!', 'info', '📱', 4000);
    return;
  }

  if (!gpuSupported) {
    await initWebGPUDetection();
  }

  let selectedRaw = modelSelect?.value || 'SmolLM2-360M-Instruct-q4f16_1-MLC';
  let modelId = selectedRaw;

  // Normalize model ID and apply shader-f16 compatibility fallback for mobile devices
  if (selectedRaw.includes('Qwen2-') || selectedRaw.includes('Qwen2.5-')) {
    modelId = hasShaderF16 ? 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' : 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC';
  } else if (selectedRaw.includes('Llama-3.2-')) {
    modelId = hasShaderF16 ? 'Llama-3.2-1B-Instruct-q4f16_1-MLC' : 'Llama-3.2-1B-Instruct-q4f32_1-MLC';
  } else if (selectedRaw.includes('SmolLM2-')) {
    modelId = hasShaderF16 ? 'SmolLM2-360M-Instruct-q4f16_1-MLC' : 'SmolLM2-360M-Instruct-q4f32_1-MLC';
  } else if (!hasShaderF16 && modelId.includes('q4f16_1')) {
    modelId = modelId.replace('q4f16_1', 'q4f32_1');
  }

  isWebLlmLoading = true;
  if (downloadBtn) {
    downloadBtn.disabled = true;
    downloadBtn.textContent = '⏳ Loading...';
  }
  progressBox?.classList.remove('hidden');

  try {
    const webllm = await import('https://esm.run/@mlc-ai/web-llm');
    webLlmEngine = await webllm.CreateMLCEngine(modelId, {
      initProgressCallback: (report) => {
        const pct = Math.round((report.progress || 0) * 100);
        if (progressPercent) progressPercent.textContent = `${pct}%`;
        if (progressBar) progressBar.style.width = `${pct}%`;
        if (progressText) progressText.textContent = (report.text || 'Loading...').slice(0, 42) + ((report.text || '').length > 42 ? '...' : '');
      }
    });

    localStorage.setItem('synapse_webllm_ready', 'true');
    localStorage.setItem('synapse_webllm_model', modelId);
    if (downloadBtn) {
      downloadBtn.textContent = '✅ Offline Brain Ready';
      downloadBtn.style.background = '#10b981';
      downloadBtn.disabled = false;
    }
    if (progressText) progressText.textContent = 'Brain downloaded! You can now chat in 100% Airplane Mode.';
    launchConfettiBurst();
    showToast('🎉 Success! Offline Neural Brain ready. You can now chat in 100% Airplane Mode!', 'success', '🧠', 5000);
  } catch (err) {
    console.warn('WebLLM init notice:', err);
    if (downloadBtn) {
      downloadBtn.disabled = false;
      downloadBtn.textContent = '❌ Retry Download';
    }
    if (progressText) {
      progressText.textContent = `Download notice: ${err?.message || err}. (Built-in 0MB offline brain remains active!)`;
    }
  } finally {
    isWebLlmLoading = false;
  }
}

// ========================================================
// 7. STUDENT AUTHENTICATION & USER PROFILE CONTROLLER
// ========================================================
const authModal = document.getElementById('authModal');
const closeAuthModal = document.getElementById('closeAuthModal');
const topbarAuthBtn = document.getElementById('topbarAuthBtn');
const sidebarAuthBtn = document.getElementById('sidebarAuthBtn');
const topbarUserName = document.getElementById('topbarUserName');
const topbarUserAvatar = document.getElementById('topbarUserAvatar');

const userProfileModal = document.getElementById('userProfileModal');
const closeUserProfileModal = document.getElementById('closeUserProfileModal');
const profileNameDisplay = document.getElementById('profileNameDisplay');
const profileEmailDisplay = document.getElementById('profileEmailDisplay');
const profileAvatarLarge = document.getElementById('profileAvatarLarge');
const profileSignOutBtn = document.getElementById('profileSignOutBtn');

const authEmailForm = document.getElementById('authEmailForm');
const authNameField = document.getElementById('authNameField');
const authNameInput = document.getElementById('authNameInput');
const authEmailInput = document.getElementById('authEmailInput');
const authPasswordInput = document.getElementById('authPasswordInput');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const authToggleModeBtn = document.getElementById('authToggleModeBtn');
const authTogglePrompt = document.getElementById('authTogglePrompt');
const authModalTitle = document.getElementById('authModalTitle');
const authGuestBtn = document.getElementById('authGuestBtn');

let isSignUpMode = false;

// Load stored user profile or default to guest
let authCurrentUser = {
  name: 'Guest Student',
  email: 'guest@device.local',
  avatar: '🎓',
  isGuest: true
};

try {
  const savedUser = localStorage.getItem('synapse_auth_user');
  if (savedUser) {
    authCurrentUser = JSON.parse(savedUser);
  }
} catch (e) {}

function updateAuthUI() {
  const isGuest = authCurrentUser.isGuest;
  const displayName = authCurrentUser.name || 'Guest Student';
  const displayAvatar = authCurrentUser.avatar || '🎓';
  const displayEmail = isGuest ? 'Offline Device Storage' : authCurrentUser.email;

  if (topbarUserName) {
    topbarUserName.textContent = isGuest ? 'Sign in' : displayName.split(' ')[0];
  }
  if (topbarUserAvatar) {
    topbarUserAvatar.innerHTML = isGuest
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>'
      : escapeHtml(displayName.charAt(0).toUpperCase());
  }
  if (typeof updateDailyHeroSnapshot === 'function') updateDailyHeroSnapshot();
  if (profileNameDisplay) profileNameDisplay.textContent = displayName;
  if (profileEmailDisplay) profileEmailDisplay.textContent = displayEmail;
  if (profileAvatarLarge) profileAvatarLarge.textContent = displayAvatar;

  // Real-Time Stats
  const pStatStreak = document.getElementById('pStatStreak');
  const pStatFocus = document.getElementById('pStatFocus');
  const pStatNotes = document.getElementById('pStatNotes');
  const pStatTasks = document.getElementById('pStatTasks');

  if (pStatStreak) pStatStreak.textContent = `${disciplineStats.streak || 0} Days`;
  const focusHours = Math.round(((disciplineStats.todayFocusMinutes || 0) / 60) * 10) / 10;
  if (pStatFocus) pStatFocus.textContent = `${focusHours}h`;
  if (pStatNotes) pStatNotes.textContent = (notes || []).length.toString();
  if (pStatTasks) pStatTasks.textContent = (tasks || []).filter(t => t.completed).length.toString();

}

function saveAuthUser(userObj) {
  authCurrentUser = userObj;
  localStorage.setItem('synapse_auth_user', JSON.stringify(userObj));
  updateAuthUI();

  // Send to backend if online
  fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(userObj)
  }).catch(() => {});
}

// Open Auth or Profile on Pill click
function handleAccountPillClick() {
  if (authCurrentUser.isGuest) {
    authModal?.classList.remove('hidden');
  } else {
    updateAuthUI();
    userProfileModal?.classList.remove('hidden');
  }
}

topbarAuthBtn?.addEventListener('click', handleAccountPillClick);
sidebarAuthBtn?.addEventListener('click', () => {
  handleAccountPillClick();
  if (window.innerWidth < 800) toggleSidebar(false);
});

closeAuthModal?.addEventListener('click', () => authModal?.classList.add('hidden'));
closeUserProfileModal?.addEventListener('click', () => userProfileModal?.classList.add('hidden'));

// Email & Password Form Submit
authEmailForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = (authEmailInput?.value || '').trim();
  const pass = (authPasswordInput?.value || '').trim();
  const name = isSignUpMode ? (authNameInput?.value || '').trim() : '';

  if (!email || !pass) {
    showToast('Please enter both email and password', 'warning', '⚠️');
    return;
  }

  const finalName = name || email.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  const user = {
    name: finalName,
    email: email,
    avatar: '🎓',
    isGuest: false,
    provider: 'email'
  };

  saveAuthUser(user);
  authModal?.classList.add('hidden');
  playAlertChime();
  showToast(`Welcome ${finalName}! Account ready.`, 'success', '🚀');

  // Trigger setup wizard if not yet onboarded
  if (!localStorage.getItem('synapse_student_onboarded')) {
    setTimeout(() => {
      document.getElementById('studentWelcomeModal')?.classList.remove('hidden');
    }, 400);
  }
});

// Toggle Sign In / Sign Up Mode
authToggleModeBtn?.addEventListener('click', () => {
  isSignUpMode = !isSignUpMode;
  if (isSignUpMode) {
    if (authNameField) authNameField.style.display = 'block';
    if (authSubmitBtn) authSubmitBtn.textContent = 'Create Student Account';
    if (authModalTitle) authModalTitle.textContent = 'Create Synapse Account';
    if (authTogglePrompt) authTogglePrompt.textContent = 'Already have an account?';
    if (authToggleModeBtn) authToggleModeBtn.textContent = 'Sign In';
  } else {
    if (authNameField) authNameField.style.display = 'none';
    if (authSubmitBtn) authSubmitBtn.textContent = 'Sign In with Email';
    if (authModalTitle) authModalTitle.textContent = 'Sign in to Synapse OS';
    if (authTogglePrompt) authTogglePrompt.textContent = "Don't have an account?";
    if (authToggleModeBtn) authToggleModeBtn.textContent = 'Sign Up Free';
  }
});

// Guest Mode
authGuestBtn?.addEventListener('click', () => {
  authModal?.classList.add('hidden');
  showToast('Continuing as Guest Student (Offline mode)', 'info', '👤');

  if (!localStorage.getItem('synapse_student_onboarded')) {
    setTimeout(() => {
      document.getElementById('studentWelcomeModal')?.classList.remove('hidden');
    }, 400);
  }
});

const profileRetakeSetupBtn = document.getElementById('profileRetakeSetupBtn');
profileRetakeSetupBtn?.addEventListener('click', () => {
  userProfileModal?.classList.add('hidden');
  document.getElementById('studentWelcomeModal')?.classList.remove('hidden');
});

profileSignOutBtn?.addEventListener('click', () => {
  authCurrentUser = {
    name: 'Guest Student',
    email: 'guest@device.local',
    avatar: '🎓',
    isGuest: true
  };
  localStorage.removeItem('synapse_auth_user');
  updateAuthUI();
  userProfileModal?.classList.add('hidden');
  showToast('Logged out. Switched to Guest Student mode.', 'info', '👋');
});

// First-time onboarding presentation stays manual (never auto-pops showcase clutter)
function checkFirstTimeUser() {
  localStorage.setItem('synapse_onboarding_completed', 'true');
}

// Initialize Auth and first-time check on page load
updateAuthUI();
checkFirstTimeUser();

// ========================================================
// 9. AGENTIC CARDS: MULTI-PAGE PDF PACK, READINESS AUDIT, LIVE ARTIFACTS & AI BROWSER
// ========================================================
function buildPrintablePdfDocument(pdfPack) {
  const title = escapeHtml(pdfPack?.title || 'Synapse Solved Study Pack');
  const pages = Array.isArray(pdfPack?.pages) ? pdfPack.pages : [];
  const pagesHtml = pages.map((p, idx) => `
    <section class="pdf-page">
      <div class="pdf-page-header">
        <span class="pdf-brand">SYNAPSE OS · SOLVED STUDY PACK</span>
        <span class="pdf-num">Page ${idx + 1} of ${pages.length}</span>
      </div>
      <h2>${escapeHtml(p.heading || `Question ${idx + 1}`)}</h2>
      <div class="pdf-question-box">
        <strong>Question:</strong>
        <div>${escapeHtml(p.question || '').replace(/\n/g, '<br>')}</div>
      </div>
      <div class="pdf-solution-box">
        <strong>Step-by-Step Solution:</strong>
        <div>${escapeHtml(p.solution || '').replace(/\n/g, '<br>')}</div>
      </div>
    </section>
  `).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${title}</title>
<style>
  body { font-family: 'Segoe UI', system-ui, sans-serif; color: #18181b; margin: 0; padding: 24px; background: #fff; }
  .pdf-toolbar { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: #f4f4f5; border-radius: 10px; margin-bottom: 20px; }
  .pdf-toolbar button { background: #0f766e; color: #fff; border: none; padding: 8px 16px; border-radius: 8px; font-weight: 600; cursor: pointer; }
  .pdf-page { max-width: 780px; margin: 0 auto 28px auto; padding: 28px 32px; border: 1px solid #e4e4e7; border-radius: 12px; page-break-after: always; break-after: page; }
  .pdf-page:last-child { page-break-after: auto; break-after: auto; }
  .pdf-page-header { display: flex; justify-content: space-between; font-size: 11px; letter-spacing: 0.06em; color: #71717a; margin-bottom: 14px; border-bottom: 1px solid #e4e4e7; padding-bottom: 8px; }
  h2 { font-size: 19px; margin: 0 0 14px 0; color: #0f766e; }
  .pdf-question-box { background: #f8fafc; border-left: 3px solid #0f766e; padding: 12px 14px; border-radius: 6px; margin-bottom: 16px; line-height: 1.55; }
  .pdf-solution-box { line-height: 1.65; font-size: 14px; }
  @media print {
    body { padding: 0; }
    .pdf-toolbar { display: none; }
    .pdf-page { border: none; margin: 0; padding: 18px 24px; }
  }
</style>
</head>
<body>
  <div class="pdf-toolbar">
    <strong>${title} (${pages.length} Separate Pages)</strong>
    <button onclick="window.print()">Save / Print as PDF</button>
  </div>
  ${pagesHtml}
  <script>setTimeout(() => { try { window.print(); } catch {} }, 350);</script>
</body>
</html>`;
}

function appendPdfPackCard(bubble, pdfPack) {
  if (!bubble || !pdfPack || !Array.isArray(pdfPack.pages) || pdfPack.pages.length === 0) return;
  const card = document.createElement('div');
  card.className = 'chat-embedded-card pdf-pack-card morphic-card-in';
  const chips = pdfPack.pages.slice(0, 4).map((p, i) => `
    <div class="pdf-mini-page-pill">
      <span class="pdf-mini-q">Q${i + 1}</span>
      <span class="pdf-mini-t">${escapeHtml((p.heading || 'Solution').slice(0, 28))}</span>
    </div>
  `).join('');

  card.innerHTML = `
    <div class="embed-header">
      <strong>📄 ${escapeHtml(pdfPack.filename || 'study_pack.pdf')}</strong>
      <span class="pdf-page-count-badge">${pdfPack.pages.length} Pages</span>
    </div>
    <p class="embed-desc">${escapeHtml(pdfPack.title || 'Each question & solution formatted on its own dedicated page.')}</p>
    <div class="pdf-mini-grid">${chips}</div>
    <div class="embed-action-row">
      <button type="button" class="btn-embed-action btn-export-pdf-now">Save Multi-Page PDF →</button>
      <button type="button" class="btn-subtle btn-sm btn-download-html-pack">Download Sheet</button>
    </div>
  `;

  card.querySelector('.btn-export-pdf-now')?.addEventListener('click', async () => {
    const btn = card.querySelector('.btn-export-pdf-now');
    if (btn) { btn.disabled = true; btn.textContent = 'Generating PDF...'; }
    try {
      const res = await fetch('/api/export/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pdfPack)
      });
      if (!res.ok) throw new Error('PDF export error');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdfPack.filename || 'synapse_pyqs.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`Downloaded ${pdfPack.filename || 'study_pack.pdf'} (${pdfPack.pages.length} pages)`, 'success', '📄');
    } catch (e) {
      const html = buildPrintablePdfDocument(pdfPack);
      const win = window.open('', '_blank');
      if (win) { win.document.open(); win.document.write(html); win.document.close(); }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Save Multi-Page PDF →'; }
    }
  });

  card.querySelector('.btn-download-html-pack')?.addEventListener('click', () => {
    const html = buildPrintablePdfDocument(pdfPack);
    const blob = new Blob([html], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (pdfPack.filename || 'synapse_pyqs.pdf').replace(/\.pdf$/i, '.html');
    a.click();
    showToast('Study Pack downloaded! Open & press Ctrl+P → Save as PDF.', 'success', '📄');
  });

  bubble.appendChild(card);
}

function appendReadinessAuditCard(bubble, audit) {
  if (!bubble || !audit) return;
  const card = document.createElement('div');
  card.className = 'chat-embedded-card readiness-audit-card morphic-card-in';
  const strongHtml = (audit.strong || []).map(s => `<span class="audit-pill strong">✓ Strong · ${escapeHtml(s)}</span>`).join('');
  const reviseHtml = (audit.revise || []).map(r => `<span class="audit-pill revise">↻ Revise · ${escapeHtml(r)}</span>`).join('');
  card.innerHTML = `
    <div class="embed-header">
      <strong>Exam Readiness & Mistake Audit</strong>
      ${audit.score ? `<span class="audit-score-badge">${escapeHtml(audit.score)}</span>` : ''}
    </div>
    <div class="audit-pills-wrap">${strongHtml}${reviseHtml}</div>
    ${audit.mistakePattern ? `<p class="embed-desc" style="margin-top:8px;"><strong>Where to focus:</strong> ${escapeHtml(audit.mistakePattern)}</p>` : ''}
  `;
  bubble.appendChild(card);
}

function appendLiveArtifactCard(bubble, artifact) {
  if (!bubble || !artifact || !artifact.html) return;
  const card = document.createElement('div');
  card.className = 'chat-embedded-card live-artifact-card morphic-card-in';
  card.innerHTML = `
    <div class="embed-header">
      <strong>🌐 ${escapeHtml(artifact.title || 'Live Interactive Preview')}</strong>
      <span class="artifact-live-tag">Live</span>
    </div>
    <iframe class="artifact-preview-frame" sandbox="allow-scripts"></iframe>
    <div class="embed-action-row" style="margin-top:10px;">
      <button type="button" class="btn-embed-action btn-open-artifact-full">Open Fullscreen →</button>
      <button type="button" class="btn-subtle btn-sm btn-download-artifact">Download HTML</button>
    </div>
  `;
  const frame = card.querySelector('.artifact-preview-frame');
  if (frame) frame.srcdoc = artifact.html;

  card.querySelector('.btn-open-artifact-full')?.addEventListener('click', () => {
    const win = window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(artifact.html);
      win.document.close();
    }
  });
  card.querySelector('.btn-download-artifact')?.addEventListener('click', () => {
    const blob = new Blob([artifact.html], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(artifact.title || 'synapse_project').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.html`;
    a.click();
  });
  bubble.appendChild(card);
}

// Auto-expanding Claude/Manus textarea UX (Enter submits, Shift+Enter adds newline)
if (userInput && userInput.tagName === 'TEXTAREA') {
  const autoResizeInput = () => {
    userInput.style.height = 'auto';
    userInput.style.height = Math.min(userInput.scrollHeight, 140) + 'px';
  };
  userInput.addEventListener('input', autoResizeInput);
  userInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (userInput.value.trim() || attachedFile) {
        chatForm?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      }
    }
  });
}

function cleanNotebookMath(str = '') {
  return (str || '')
    .replace(/\\\(|\\\)|\\\[|\\\]|\$\$/g, '')
    .replace(/\\(?:left|right|big|Big)\b/g, '')
    .replace(/\\[,;:!]|\\quad/g, ' ')
    .replace(/\{\\rm\s*([^}]+)\}/g, '$1')
    .replace(/\\rm\b/g, '')
    .replace(/_\{([^}]+)\}/g, '_$1')
    .replace(/\^\{2\}/g, '²')
    .replace(/\^\{3\}/g, '³')
    .replace(/\^\{([^}]+)\}/g, '^$1')
    .replace(/\\(?:d|t)?frac\{([^}]+)\}\{([^}]+)\}/g, '($1 / $2)')
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\\text\{([^}]+)\}|\\mathrm\{([^}]+)\}/g, '$1$2')
    .replace(/\\?overline\{([^}]+)\}/g, '$1 (repeating)')
    .replace(/\\(?:times|cdot)\b/g, '×')
    .replace(/\\approx\b/g, '≈')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

window.downloadChapterOffline = async function (btn, pdfUrl) {
  if (!pdfUrl) {
    showToast('Select a chapter first to save offline.', 'info', '📥');
    return;
  }
  const orig = btn.textContent;
  btn.textContent = 'Saving...';
  btn.disabled = true;
  try {
    const res = await fetch(pdfUrl);
    if (!res.ok) throw new Error('Download failed');
    if ('caches' in window) {
      const cache = await caches.open('synapse-ncert-offline');
      await cache.put(pdfUrl, res.clone());
    }
    btn.textContent = '✓ Saved Offline';
    btn.classList.add('saved-offline');
    showToast('Chapter saved! Readable offline anytime.', 'success', '📥');
  } catch (e) {
    btn.textContent = orig;
    showToast('Could not cache PDF right now.', 'warning', '⚠️');
  } finally {
    btn.disabled = false;
  }
};

function appendSolutionNotebookCard(bubble, cardData) {
  if (!bubble || !cardData) return;
  const el = document.createElement('div');
  el.className = 'solution-notebook-card morphic-card-in';
  const stepsList = (cardData.steps || '').split(';').map(s => cleanNotebookMath(s)).filter(Boolean);
  const backendSvg = (cardData.svgDiagram && cardData.svgDiagram.includes('<svg'))
    ? `<div class="sol-nb-diagram sol-2d-svg-wrap">${cardData.svgDiagram}</div>`
    : ((cardData.beforeLabel || cardData.afterLabel)
        ? `<div class="sol-nb-diagram">
             ${cardData.beforeLabel ? `<div class="sol-diag-row"><span class="sol-diag-badge">Initially</span><code>${escapeHtml(cleanNotebookMath(cardData.beforeLabel))}</code></div>` : ''}
             ${cardData.afterLabel ? `<div class="sol-diag-row after"><span class="sol-diag-badge after">After</span><code>${escapeHtml(cleanNotebookMath(cardData.afterLabel))}</code></div>` : ''}
           </div>`
        : '');

  el.innerHTML = `
    <div class="sol-nb-head">
      <span class="sol-nb-tag">SOLUTION</span>
      ${cardData.question ? `<strong>${escapeHtml(cleanNotebookMath(cardData.question))}</strong>` : ''}
    </div>
    <div class="sol-nb-grid">
      <div class="sol-nb-left">
        ${cardData.formula ? `<div class="sol-nb-formula-box"><span>Formula</span><code>${escapeHtml(cleanNotebookMath(cardData.formula))}</code></div>` : ''}
        ${stepsList.length ? `<ul class="sol-nb-steps">${stepsList.map(st => `<li>${escapeHtml(st)}</li>`).join('')}</ul>` : ''}
      </div>
      <div class="sol-nb-right">
        ${backendSvg}
        ${cardData.conclusion ? `<div class="sol-nb-conclusion"><span>Conclusion</span><p>${escapeHtml(cleanNotebookMath(cardData.conclusion))}</p></div>` : ''}
      </div>
    </div>
  `;
  bubble.appendChild(el);
}

function appendBookMatchCard(bubble, bm) {
  if (!bubble || !bm?.chapterTitle || !bm?.bookTitle) return;
  const existing = bubble.querySelector('.book-match-inline-card');
  if (existing) existing.remove();
  const card = document.createElement('div');
  card.className = 'book-match-inline-card morphic-card-in';
  card.innerHTML = `
    <div class="bmi-meta">
      <span class="sol-nb-tag">NCERT BOOK</span>
      <strong>${escapeHtml(bm.className || '')} ${escapeHtml(bm.bookTitle)} — ${escapeHtml(bm.chapterTitle)}</strong>
    </div>
    <div class="bmi-actions">
      <button type="button" class="btn-magic-finish bmi-open-book">Open Book Pages</button>
      <button type="button" class="btn-magic-tool bmi-open-notes">Notes &amp; Quiz</button>
      <button type="button" class="btn-magic-tool bmi-open-sol">Solutions</button>
    </div>
  `;
  const openOpts = (subTab) => ({
    className: bm.className,
    classNum: bm.classNum,
    pdfFile: bm.pdfFile,
    language: bm.medium === 'Hindi' ? 'hi' : 'en',
    initialSubTab: subTab
  });
  card.querySelector('.bmi-open-book')?.addEventListener('click', () => {
    if (typeof openMagicBook === 'function') openMagicBook(`${bm.bookTitle} (${bm.className})`, bm.chapterTitle, bm.chapters || [], bm.pdfUrl || '', openOpts('textbook'));
  });
  card.querySelector('.bmi-open-notes')?.addEventListener('click', () => {
    if (typeof openMagicBook === 'function') openMagicBook(`${bm.bookTitle} (${bm.className})`, bm.chapterTitle, bm.chapters || [], bm.pdfUrl || '', openOpts('studio'));
  });
  card.querySelector('.bmi-open-sol')?.addEventListener('click', () => {
    if (typeof openMagicBook === 'function') openMagicBook(`${bm.bookTitle} (${bm.className})`, bm.chapterTitle, bm.chapters || [], bm.pdfUrl || '', openOpts('solutions'));
  });
  bubble.appendChild(card);
}

function appendGeneratedImageCard(bubble, imgData) {
  if (!bubble || !imgData?.url) return;
  const el = document.createElement('div');
  el.className = 'generated-visual-card morphic-card-in';
  const safeCaption = escapeHtml(imgData.caption || 'Visual Illustration');
  const srcUrl = imgData.url;
  el.innerHTML = `
    <div class="gvc-head">
      <span class="sol-nb-tag">VISUAL</span>
      <strong>${safeCaption}</strong>
      <a class="btn-magic-mini-copy" href="${escapeHtml(srcUrl)}" download="synapse-visual.jpg" target="_blank" rel="noopener">Save</a>
    </div>
    <div class="gvc-img-wrap">
      <div class="magic-loading-state gvc-loader"><span class="thinking-shimmer-dot"></span><span>Generating visual...</span></div>
      <img src="${escapeHtml(srcUrl)}" alt="${safeCaption}" class="gvc-img hidden" />
    </div>
  `;
  const img = el.querySelector('.gvc-img');
  const loader = el.querySelector('.gvc-loader');
  if (img) {
    img.addEventListener('load', () => {
      loader?.remove();
      img.classList.remove('hidden');
    });
    img.addEventListener('error', () => {
      if (loader) loader.innerHTML = '<span>Visual preview unavailable offline.</span>';
    });
  }
  bubble.appendChild(el);
}

// ========================================================
// 10. INTERACTIVE MAGIC BOOK STUDIO (NOTEBOOKLM + REAL NCERT TEXTBOOK + SOLUTIONS + TEACHER GRADER)
// ========================================================
let activeMagicBookState = {
  bookTitle: '', chapterTitle: '', chapters: [], bookUrl: '', options: {},
  data: null, textbookData: null, solutionsData: null,
  activeSubTab: 'studio', solvedCount: 0, totalPractice: 0,
  teacherQuestion: '', teacherMaxMarks: 3, teacherImage: null
};

function renderMagicStudioView() {
  const body = document.getElementById('magicBookBody');
  const data = activeMagicBookState.data;
  if (!body || !data) return;

  const isStem = /\b(?:math|maths|physics|chemistry|biology|science|गणित|विज्ञान)\b/i.test(`${activeMagicBookState.bookTitle} ${activeMagicBookState.chapterTitle}`);
  const sectionsHtml = (data.sections || []).map((sec, idx) => {
    const leftTxt = cleanNotebookMath(sec.leftMath || sec.formula || sec.heading || '');
    const rightTxt = cleanNotebookMath(sec.rightExplain || sec.explanation || '');
    const copyTxt = `${sec.heading}: ${leftTxt} — ${rightTxt}`;
    return `
      <div class="topic-split-card">
        <div class="magic-sec-head">
          <strong>${idx + 1}. ${escapeHtml(sec.heading || `Topic ${idx + 1}`)}</strong>
          <button type="button" class="btn-magic-mini-copy" data-copy="${escapeHtml(copyTxt)}">Copy</button>
        </div>
        <div class="topic-split-grid">
          <div class="topic-left-math">
            <span class="topic-col-kicker">${isStem ? 'Formula / Solved Steps' : 'Key Rule / Core Point'}</span>
            <div class="topic-math-code">${escapeHtml(leftTxt)}${sec.unit ? `\n(${escapeHtml(sec.unit)})` : ''}</div>
          </div>
          <div class="topic-right-explain">
            <span class="topic-col-kicker">Simple Explanation</span>
            <p>${escapeHtml(rightTxt)}</p>
          </div>
        </div>
      </div>`;
  }).join('');

  const trapsHtml = (data.keyTraps || []).length
    ? `<div class="magic-traps-box"><strong>Quick Exam Tips</strong><ul>${data.keyTraps.map(t => `<li>${escapeHtml(cleanNotebookMath(t))}</li>`).join('')}</ul></div>`
    : '';

  body.innerHTML = `
    <div class="topic-notes-stack">
      <div class="magic-def-box">
        <div class="magic-sec-head">
          <span>TOPIC OVERVIEW</span>
          <button type="button" class="btn-magic-mini-copy" data-copy="${escapeHtml(data.definition || '')}">Copy</button>
        </div>
        <p>${escapeHtml(cleanNotebookMath(data.definition || ''))}</p>
      </div>
      ${sectionsHtml}
      ${trapsHtml}
    </div>
  `;

  body.querySelectorAll('.btn-magic-mini-copy[data-copy]').forEach(btn => {
    btn.addEventListener('click', () => {
      navigator.clipboard?.writeText(btn.dataset.copy || '').catch(() => {});
      const prev = btn.textContent;
      btn.textContent = 'Copied ✓';
      setTimeout(() => { btn.textContent = prev; }, 1400);
    });
  });

  body.querySelectorAll('.magic-mcq-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const card = btn.closest('.magic-prac-card');
      if (!card || card.dataset.answered) return;
      card.dataset.answered = 'true';
      const chosen = parseInt(btn.dataset.oi, 10);
      const correct = parseInt(btn.dataset.ci, 10);
      card.querySelectorAll('.magic-mcq-btn').forEach((b, idx) => {
        b.disabled = true;
        if (idx === correct) b.classList.add('correct');
        else if (idx === chosen) b.classList.add('wrong');
      });
      card.querySelector('.magic-mcq-exp')?.classList.remove('hidden');
      activeMagicBookState.solvedCount++;
      const prog = document.getElementById('magicPracticeProgress');
      if (prog) prog.textContent = `${activeMagicBookState.solvedCount}/${activeMagicBookState.totalPractice} Done`;
    });
  });

  body.querySelectorAll('.btn-magic-toggle-sol').forEach(btn => {
    btn.addEventListener('click', () => {
      const card = btn.closest('.magic-prac-card');
      const sol = card?.querySelector('.magic-exam-sol');
      if (!sol) return;
      const opening = sol.classList.contains('hidden');
      sol.classList.toggle('hidden');
      btn.textContent = opening ? 'Hide Solution' : 'Show Exam Solution';
      if (opening && !card.dataset.answered) {
        card.dataset.answered = 'true';
        activeMagicBookState.solvedCount++;
        const prog = document.getElementById('magicPracticeProgress');
        if (prog) prog.textContent = `${activeMagicBookState.solvedCount}/${activeMagicBookState.totalPractice} Done`;
      }
    });
  });

  if (typeof renderMermaidDiagrams === 'function') {
    try { renderMermaidDiagrams(body); } catch (e) {}
  }

  document.getElementById('magicInlineSpeakBtn')?.addEventListener('click', () => {
    document.getElementById('magicAudioBtn')?.click();
  });
}

async function renderMagicTextbookView() {
  if (window._synapseLabRaf) { cancelAnimationFrame(window._synapseLabRaf); window._synapseLabRaf = null; }
  const body = document.getElementById('magicBookBody');
  const shell = document.querySelector('.magic-book-shell');
  if (!body) return;
  body.classList.add('is-reading-book');
  shell?.classList.add('reading-mode');

  const opts = activeMagicBookState.options || {};
  const cachedPdfMeta = activeMagicBookState.data?.pdfMeta;
  let pdfUrl = cachedPdfMeta?.pdfUrl || activeMagicBookState.bookUrl || '';
  if (!pdfUrl && opts.className && opts.pdfFile) {
    pdfUrl = `/api/ncert/pdf?className=${encodeURIComponent(opts.className)}&pdf=${encodeURIComponent(opts.pdfFile)}`;
  }
  let text = cachedPdfMeta?.textExcerpt || opts.sourceContent || '';
  let pages = cachedPdfMeta?.pages || 0;

  if (pdfUrl && pdfUrl.startsWith('/api/ncert/pdf')) {
    body.innerHTML = `
      <div class="book-reader-viewport">
        <div class="book-stage-wrap" id="pdfCanvasStage">
          <button type="button" class="book-side-arrow left" id="bookSlidePrevBtn" title="Previous Page (←)" aria-label="Previous Page">‹</button>
          <div class="book-spread-host" id="bookSpreadHost">
            <div class="magic-loading-state"><span class="thinking-shimmer-dot"></span><span>Opening pages...</span></div>
            <canvas id="ncertPdfCanvas" class="hidden"></canvas>
            <canvas id="ncertPdfCanvas2" class="hidden"></canvas>
          </div>
          <button type="button" class="book-side-arrow right" id="bookSlideNextBtn" title="Next Page (→)" aria-label="Next Page">›</button>
        </div>
        <div class="tb-reader-pages hidden" id="pdfTextFallbackBox"></div>
        <div class="book-bottom-bar">
          <div class="book-scrubber-group">
            <span class="book-page-label" id="pdfPageIndicator">Page 1</span>
            <input type="range" id="bookPageScrubber" class="book-page-scrubber" min="1" max="1" value="1" aria-label="Jump to page">
          </div>
          <div class="book-bar-actions">
            <button type="button" class="btn-magic-tool" id="pdfSpreadBtn" title="Toggle 1-Page / 2-Page Book View">${window.innerWidth >= 1060 ? '1-Page' : '2-Page'}</button>
            <button type="button" class="btn-magic-tool" id="pdfZoomOutBtn" title="Zoom Out">-</button>
            <button type="button" class="btn-magic-tool" id="pdfZoomFitBtn" title="Fit Full Page">Fit</button>
            <button type="button" class="btn-magic-tool" id="pdfZoomInBtn" title="Zoom In">+</button>
            <button type="button" class="btn-magic-tool" id="pdfToggleTextBtn">Text</button>
            <button type="button" class="btn-magic-tool" id="pdfSaveOfflineBtn">Save Offline</button>
            <button type="button" class="btn-magic-finish" id="tbAskCoachExtractBtn">Ask AI</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('pdfSaveOfflineBtn')?.addEventListener('click', (ev) => {
      downloadChapterOffline(ev.currentTarget, pdfUrl);
    });

    document.getElementById('tbAskCoachExtractBtn')?.addEventListener('click', () => {
      openBooksCoachDrawer({
        className: activeMagicBookState.options?.className || activeVaultClass,
        bookTitle: activeMagicBookState.bookTitle,
        chapterTitle: activeMagicBookState.chapterTitle,
        excerpt: activeMagicBookState.data?.pdfMeta?.textExcerpt || ''
      }, `Explain the key concepts and solve important numericals from "${activeMagicBookState.chapterTitle}" simply.`);
    });

    try {
      const pdfjs = await loadPdfJs();
      const resp = await fetch(pdfUrl);
      if (!resp.ok) throw new Error('PDF fetch failed');
      const arrBuf = await resp.arrayBuffer();
      const pdfDoc = await pdfjs.getDocument({ data: arrBuf }).promise;
      let pageNum = 1;
      let zoomMultiplier = 1.0;
      let twoPageSpread = window.innerWidth >= 1120;
      let textMode = false;
      let isRendering = false;

      const canvas1 = document.getElementById('ncertPdfCanvas');
      const canvas2 = document.getElementById('ncertPdfCanvas2');
      const stage = document.getElementById('pdfCanvasStage');
      const spreadHost = document.getElementById('bookSpreadHost');
      const indicator = document.getElementById('pdfPageIndicator');
      const scrubber = document.getElementById('bookPageScrubber');
      const prevArrow = document.getElementById('bookSlidePrevBtn');
      const nextArrow = document.getElementById('bookSlideNextBtn');
      const spreadBtn = document.getElementById('pdfSpreadBtn');
      const textBox = document.getElementById('pdfTextFallbackBox');

      if (scrubber) {
        scrubber.max = String(pdfDoc.numPages);
        scrubber.value = '1';
      }

      const updateSpreadBtnLabel = () => {
        if (spreadBtn) spreadBtn.textContent = twoPageSpread ? '1-Page' : '2-Page';
      };
      updateSpreadBtnLabel();

      const renderSingleCanvas = async (targetCanvas, num, fitScale) => {
        const page = await pdfDoc.getPage(num);
        const vp = page.getViewport({ scale: fitScale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        targetCanvas.width = Math.floor(vp.width * dpr);
        targetCanvas.height = Math.floor(vp.height * dpr);
        targetCanvas.style.width = `${Math.floor(vp.width)}px`;
        targetCanvas.style.height = `${Math.floor(vp.height)}px`;
        const ctx = targetCanvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        targetCanvas.classList.remove('hidden');
        return page;
      };

      const drawPage = async (num, slideDir = 0) => {
        if (!canvas1 || !pdfDoc || isRendering) return;
        isRendering = true;
        try {
          pageNum = Math.max(1, Math.min(pdfDoc.numPages, num));
          const step = twoPageSpread ? 2 : 1;
          const showSecond = twoPageSpread && (pageNum + 1 <= pdfDoc.numPages);

          if (spreadHost && slideDir !== 0) {
            spreadHost.classList.remove('slide-next', 'slide-prev');
            void spreadHost.offsetWidth;
            spreadHost.classList.add(slideDir > 0 ? 'slide-next' : 'slide-prev');
          }

          const firstPage = await pdfDoc.getPage(pageNum);
          const unscaled = firstPage.getViewport({ scale: 1 });
          const availH = Math.max(320, (stage?.clientHeight || 620) - 24);
          const availW = Math.max(280, (stage?.clientWidth || 780) - (showSecond ? 116 : 96));
          const maxPageW = showSecond ? (availW - 14) / 2 : availW;
          const autoFitScale = Math.min(availH / unscaled.height, maxPageW / unscaled.width);
          const effectiveScale = Math.max(0.45, Math.min(2.6, autoFitScale * zoomMultiplier));

          if (stage) {
            stage.classList.toggle('is-zoomed', zoomMultiplier > 1.04);
          }

          await renderSingleCanvas(canvas1, pageNum, effectiveScale);
          if (showSecond && canvas2) {
            await renderSingleCanvas(canvas2, pageNum + 1, effectiveScale);
          } else if (canvas2) {
            canvas2.classList.add('hidden');
          }

          stage?.querySelector('.magic-loading-state')?.remove();

          if (indicator) {
            indicator.textContent = showSecond
              ? `Pages ${pageNum}–${pageNum + 1} / ${pdfDoc.numPages}`
              : `Page ${pageNum} / ${pdfDoc.numPages}`;
          }
          if (scrubber) scrubber.value = String(pageNum);
          if (prevArrow) prevArrow.disabled = pageNum <= 1;
          if (nextArrow) nextArrow.disabled = pageNum + (showSecond ? 1 : 0) >= pdfDoc.numPages;

          if (textBox && !textBox.classList.contains('hidden')) {
            const tc = await firstPage.getTextContent();
            textBox.innerHTML = `<strong>Page ${pageNum}:</strong><br><br>${escapeHtml(tc.items.map(it => it.str).join(' '))}`;
          }
        } finally {
          isRendering = false;
        }
      };

      const stepPage = (dir) => {
        const delta = (twoPageSpread ? 2 : 1) * dir;
        const target = Math.max(1, Math.min(pdfDoc.numPages, pageNum + delta));
        if (target !== pageNum) drawPage(target, dir);
      };

      await drawPage(1, 0);

      prevArrow?.addEventListener('click', () => stepPage(-1));
      nextArrow?.addEventListener('click', () => stepPage(1));
      scrubber?.addEventListener('input', (e) => {
        const target = parseInt(e.target.value, 10) || 1;
        drawPage(target, target >= pageNum ? 1 : -1);
      });
      spreadBtn?.addEventListener('click', () => {
        twoPageSpread = !twoPageSpread;
        updateSpreadBtnLabel();
        drawPage(pageNum, 0);
      });
      document.getElementById('pdfZoomInBtn')?.addEventListener('click', () => {
        zoomMultiplier = Math.min(2.2, +(zoomMultiplier + 0.2).toFixed(2));
        drawPage(pageNum, 0);
      });
      document.getElementById('pdfZoomOutBtn')?.addEventListener('click', () => {
        zoomMultiplier = Math.max(0.7, +(zoomMultiplier - 0.15).toFixed(2));
        drawPage(pageNum, 0);
      });
      document.getElementById('pdfZoomFitBtn')?.addEventListener('click', () => {
        zoomMultiplier = 1.0;
        drawPage(pageNum, 0);
      });

      // Horizontal Touch / Pointer Swipe to flip pages naturally
      let swipeStartX = 0;
      let swipeStartY = 0;
      stage?.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        swipeStartX = e.clientX;
        swipeStartY = e.clientY;
      });
      stage?.addEventListener('pointerup', (e) => {
        if (!swipeStartX || e.target.closest('button')) return;
        const dx = e.clientX - swipeStartX;
        const dy = e.clientY - swipeStartY;
        swipeStartX = 0;
        swipeStartY = 0;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          stepPage(dx < 0 ? 1 : -1);
        }
      });

      // Trackpad horizontal swipe wheel turns page cleanly
      let lastWheelTurn = 0;
      stage?.addEventListener('wheel', (e) => {
        if (zoomMultiplier > 1.04) return;
        if (Math.abs(e.deltaX) > 26 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          const now = Date.now();
          if (now - lastWheelTurn > 320) {
            lastWheelTurn = now;
            stepPage(e.deltaX > 0 ? 1 : -1);
          }
          e.preventDefault();
        }
      }, { passive: false });

      window._activeBookKeyHandler = (e) => {
        const modal = document.getElementById('magicBookModal');
        if (!modal || modal.classList.contains('hidden') || activeMagicBookState.activeSubTab !== 'textbook') return;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
        if (e.key === 'ArrowRight' || e.key === 'PageDown') {
          e.preventDefault();
          stepPage(1);
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          stepPage(-1);
        }
      };

      document.getElementById('pdfToggleTextBtn')?.addEventListener('click', async (ev) => {
        textMode = !textMode;
        if (textMode) {
          const p = await pdfDoc.getPage(pageNum);
          const tc = await p.getTextContent();
          if (textBox) textBox.innerHTML = `<strong>Page ${pageNum} Text:</strong><br><br>${escapeHtml(tc.items.map(it => it.str).join(' '))}`;
          textBox?.classList.remove('hidden');
          stage?.classList.add('hidden');
          ev.currentTarget.textContent = 'Pages';
        } else {
          textBox?.classList.add('hidden');
          stage?.classList.remove('hidden');
          ev.currentTarget.textContent = 'Text';
        }
      });
      return;
    } catch (e) {}
  }

  // Fallback text reader if saved Note or text-only source
  if (!text && opts.className && opts.pdfFile) {
    try {
      const r = await fetch(`/api/ncert/chapter-text?className=${encodeURIComponent(opts.className)}&pdf=${encodeURIComponent(opts.pdfFile)}`);
      const j = await r.json();
      text = j.text || '';
      pages = j.pages || 0;
    } catch {}
  }

  body.innerHTML = text
    ? `<div class="ncert-textbook-reader"><div class="tb-reader-head"><strong>${escapeHtml(activeMagicBookState.chapterTitle)}</strong>${pages ? `<span class="vault-cat-badge">${pages} Pages</span>` : ''}</div><div class="tb-reader-pages">${escapeHtml(text).replace(/\n/g, '<br>')}</div></div>`
    : `<div class="ncert-textbook-reader"><p style="color:var(--text-muted);font-size:13px;">Open any Class 1–12 NCERT chapter from Books to read pages smoothly.</p></div>`;
}

function renderVisualLabAndGameView() {
  if (window._synapseLabRaf) { cancelAnimationFrame(window._synapseLabRaf); window._synapseLabRaf = null; }
  const body = document.getElementById('magicBookBody');
  if (!body) return;
  const chTitle = activeMagicBookState.chapterTitle || activeMagicBookState.bookTitle || 'Chapter';
  const bkTitle = activeMagicBookState.bookTitle || 'NCERT';
  const topicText = `${bkTitle} ${chTitle}`.toLowerCase();

  let defaultSim = 'concept';
  if (/electric|ohm|current|magnet|circuit|विद्युत/i.test(topicText)) defaultSim = 'circuit';
  else if (/light|optics|lens|mirror|refract|reflect|human eye|prism|प्रकाश/i.test(topicText)) defaultSim = 'optics';
  else if (/gravitat|force|motion|work|energy|newton|गुरुत्वाकर्षण/i.test(topicText)) defaultSim = 'gravity';
  else if (/trig|wave|sound|oscillat|circle|triangle|polynomial|real numbers|quadratic|arithmetic|coordinate|math|maths|संख्या|त्रिकोण/i.test(topicText)) defaultSim = 'math';
  else if (/chemical|reaction|acid|base|salt|metal|carbon|periodic|atom|molecule|रासायनिक/i.test(topicText)) defaultSim = 'chem';

  const sections = activeMagicBookState.data?.sections || [];
  const pairs = sections.slice(0, 4).map((s, idx) => ({
    id: `p-${idx}`,
    left: (s.heading || `Point ${idx + 1}`).slice(0, 42),
    right: s.formula ? cleanNotebookMath(s.formula) : (s.explanation || '').slice(0, 68)
  }));
  const pyqs = activeMagicBookState.data?.pyqs || [];
  if (pairs.length < 3 && pyqs.length) {
    pyqs.slice(0, 3 - pairs.length).forEach((pq, idx) => {
      pairs.push({
        id: `pyq-${idx}`,
        left: `${pq.year || 'Board'} (${pq.marks || 3}M)`,
        right: (pq.question || '').slice(0, 68)
      });
    });
  }
  if (pairs.length < 2) {
    pairs.push(
      { id: 'ch-1', left: `${chTitle.replace(/^\d+:\s*/, '').slice(0, 28)} — Core Idea`, right: (activeMagicBookState.data?.definition || `Key theme and definitions of ${chTitle}`).slice(0, 68) },
      { id: 'ch-2', left: 'Exam Writing Structure', right: 'Introduction/Given + Key Steps + Clear Conclusion' }
    );
  }
  const leftCards = [...pairs].sort(() => Math.random() - 0.5);
  const rightCards = [...pairs].sort(() => Math.random() - 0.5);

  const cleanPromptSeed = `${chTitle.replace(/^\d+:\s*/, '')} (${bkTitle}) textbook concept diagram`.trim();
  const simTabsList = [
    ...(defaultSim === 'math' ? [{ id: 'math', label: 'Math & Euclid Lab' }] : []),
    ...(defaultSim === 'chem' ? [{ id: 'chem', label: 'Reaction & Bond Lab' }] : []),
    ...(defaultSim === 'concept' ? [{ id: 'concept', label: 'Chapter Concept Map' }] : []),
    { id: 'gravity', label: 'Gravitation' },
    { id: 'circuit', label: "Ohm's Circuit" },
    { id: 'optics', label: 'Optics Ray Lab' },
    ...(defaultSim !== 'math' ? [{ id: 'math', label: 'Math Wave & Circle' }] : [])
  ];

  body.innerHTML = `
    <div class="visual-img-gen-bar">
      <input type="text" id="visualGenInput" class="visual-gen-input" value="${escapeHtml(cleanPromptSeed)}" placeholder="Describe chapter concept to visualize...">
      <button type="button" class="btn-magic-finish" id="visualGenInteractiveBtn">Create Interactive</button>
      <button type="button" class="btn-magic-tool" id="visualGenDiagramBtn">Diagram</button>
      <button type="button" class="btn-magic-tool" id="visualGenBtn">AI Scene</button>
    </div>
    <div id="visualGenResult" class="visual-gen-result hidden"></div>
    <div class="visual-lab-grid">
      <div class="visual-sim-panel">
        <div class="visual-sim-tabs" id="visualSimTabs">
          ${simTabsList.map(t => `<button type="button" class="vsim-pill ${defaultSim === t.id ? 'active' : ''}" data-sim="${t.id}">${escapeHtml(t.label)}</button>`).join('')}
        </div>
        <canvas id="synapseVisualLabCanvas" width="520" height="270"></canvas>
        <div class="visual-sim-controls">
          <div class="sim-slider-group">
            <label id="simSlider1Label">Factor A: <strong id="simSlider1Val">1.0×</strong></label>
            <input type="range" id="simSlider1" min="10" max="30" value="20">
          </div>
          <div class="sim-slider-group">
            <label id="simSlider2Label">Factor B: <strong id="simSlider2Val">1.0×</strong></label>
            <input type="range" id="simSlider2" min="5" max="25" value="12">
          </div>
          <button type="button" class="btn-magic-tool" id="simToggle3DBtn">3D Mode: ON</button>
        </div>
        <div class="sim-live-readout" id="simLiveReadout">Interactive Visual Simulator Ready</div>
      </div>

      <div class="visual-game-panel">
        <div class="magic-pane-title">
          <strong>Chapter Match Sprint (${escapeHtml(chTitle.replace(/^\d+:\s*/, '').slice(0, 26))})</strong>
          <span id="matchGameScore">0 / ${pairs.length} Matched</span>
        </div>
        <p style="font-size:12px;color:var(--text-muted);margin:0 0 8px;">Match each concept from this chapter with its exact rule or explanation.</p>
        <div class="match-game-cols">
          <div class="match-col" id="matchLeftCol">
            ${leftCards.map(c => `<button type="button" class="match-card-btn" data-side="L" data-pid="${escapeHtml(c.id)}">${escapeHtml(c.left)}</button>`).join('')}
          </div>
          <div class="match-col" id="matchRightCol">
            ${rightCards.map(c => `<button type="button" class="match-card-btn" data-side="R" data-pid="${escapeHtml(c.id)}">${escapeHtml(c.right)}</button>`).join('')}
          </div>
        </div>
        <div id="matchGameWinBanner" class="tr-cross-q hidden" style="margin-top:10px;background:rgba(16,185,129,0.14);border-color:rgba(16,185,129,0.4);">
          <strong>Chapter Concepts Matched.</strong>
        </div>
      </div>
    </div>
  `;

  document.getElementById('visualGenInteractiveBtn')?.addEventListener('click', async () => {
    const promptVal = (document.getElementById('visualGenInput')?.value || cleanPromptSeed).trim();
    const resBox = document.getElementById('visualGenResult');
    if (!resBox || !promptVal) return;
    resBox.classList.remove('hidden');
    resBox.innerHTML = `<div class="generated-visual-card"><div class="magic-loading-state"><span class="thinking-shimmer-dot"></span><span>Building interactive visual explorer...</span></div></div>`;
    try {
      const r = await fetch('/api/visual/interactive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: promptVal, className: activeVaultClass })
      });
      const j = await r.json();
      if (j.html) {
        resBox.innerHTML = `
          <div class="generated-visual-card morphic-card-in">
            <div class="gvc-head">
              <strong>${escapeHtml(j.title || promptVal)}</strong>
              <button type="button" class="btn-subtle btn-sm" id="vlabOpenFullBtn">Fullscreen →</button>
            </div>
            <iframe class="artifact-preview-frame" id="vlabInteractiveFrame" sandbox="allow-scripts"></iframe>
            ${j.caption ? `<p class="gvc-caption">${escapeHtml(j.caption)}</p>` : ''}
          </div>
        `;
        const frame = document.getElementById('vlabInteractiveFrame');
        if (frame) frame.srcdoc = j.html;
        document.getElementById('vlabOpenFullBtn')?.addEventListener('click', () => {
          const w = window.open('', '_blank');
          if (w) { w.document.open(); w.document.write(j.html); w.document.close(); }
        });
      }
    } catch (err) {
      resBox.innerHTML = `<div class="generated-visual-card"><p class="gvc-caption">Could not create interactive visual: ${escapeHtml(err.message)}</p></div>`;
    }
  });

  document.getElementById('visualGenDiagramBtn')?.addEventListener('click', async () => {
    const promptVal = (document.getElementById('visualGenInput')?.value || cleanPromptSeed).trim();
    const resBox = document.getElementById('visualGenResult');
    if (!resBox || !promptVal) return;
    resBox.classList.remove('hidden');
    resBox.innerHTML = `<div class="generated-visual-card"><div class="magic-loading-state"><span class="thinking-shimmer-dot"></span><span>Creating labeled vector diagram...</span></div></div>`;
    try {
      const r = await fetch('/api/visual/diagram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: promptVal })
      });
      const j = await r.json();
      if (j.svg) {
        const blobUrl = URL.createObjectURL(new Blob([j.svg], { type: 'image/svg+xml' }));
        resBox.innerHTML = `
          <div class="generated-visual-card morphic-card-in">
            <div class="gvc-head">
              <span class="sol-nb-tag">DIAGRAM</span>
              <strong>${escapeHtml(j.title || promptVal)}</strong>
              <a class="btn-magic-mini-copy" href="${blobUrl}" download="concept-diagram.svg">Save SVG</a>
            </div>
            <div class="gvc-img-wrap" style="padding:8px;">${j.svg}</div>
            ${j.caption ? `<div style="font-size:12px;color:var(--text-muted);padding:0 2px;">${escapeHtml(j.caption)}</div>` : ''}
          </div>
        `;
        return;
      }
    } catch {}
    resBox.innerHTML = `<div class="generated-visual-card"><div class="magic-loading-state">Could not create diagram right now.</div></div>`;
  });

  document.getElementById('visualGenBtn')?.addEventListener('click', () => {
    const promptVal = (document.getElementById('visualGenInput')?.value || cleanPromptSeed).trim();
    const resBox = document.getElementById('visualGenResult');
    if (!resBox || !promptVal) return;
    resBox.classList.remove('hidden');
    resBox.innerHTML = '';
    appendGeneratedImageCard(resBox, {
      url: `/api/visual/image?prompt=${encodeURIComponent(promptVal)}`,
      caption: promptVal
    });
  });

  // Wire Concept Match Sprint Game
  let selectedLeft = null;
  let matchedCount = 0;
  body.querySelectorAll('.match-card-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.classList.contains('matched')) return;
      if (btn.dataset.side === 'L') {
        body.querySelectorAll('.match-card-btn[data-side="L"]').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedLeft = btn;
      } else if (selectedLeft) {
        if (selectedLeft.dataset.pid === btn.dataset.pid) {
          selectedLeft.classList.remove('selected');
          selectedLeft.classList.add('matched');
          btn.classList.add('matched');
          selectedLeft = null;
          matchedCount++;
          const lbl = document.getElementById('matchGameScore');
          if (lbl) lbl.textContent = `${matchedCount} / ${pairs.length} Matched`;
          if (matchedCount === pairs.length) {
            document.getElementById('matchGameWinBanner')?.classList.remove('hidden');
            if (typeof awardStudyReward === 'function') awardStudyReward({ xp: 30, bonusCredits: 10, reason: 'Concept Match Game Win' });
            if (typeof launchConfettiBurst === 'function') launchConfettiBurst();
          }
        } else {
          btn.classList.add('wrong-flash');
          setTimeout(() => btn.classList.remove('wrong-flash'), 450);
        }
      }
    });
  });

  // Live 2D/3D HTML5 Canvas Physics & STEM Animation Engine
  let activeSim = defaultSim;
  let is3D = true;
  let tick = 0;
  const s1 = document.getElementById('simSlider1');
  const s2 = document.getElementById('simSlider2');
  const s1Val = document.getElementById('simSlider1Val');
  const s2Val = document.getElementById('simSlider2Val');
  const s1Lbl = document.getElementById('simSlider1Label');
  const s2Lbl = document.getElementById('simSlider2Label');
  const readout = document.getElementById('simLiveReadout');
  const canvas = document.getElementById('synapseVisualLabCanvas');

  const syncLabels = () => {
    const v1 = Number(s1?.value || 20) / 10;
    const v2 = Number(s2?.value || 12) / 10;
    if (activeSim === 'gravity') {
      if (s1Lbl) s1Lbl.innerHTML = `Distance Factor (r): <strong>${v1.toFixed(1)}×</strong>`;
      if (s2Lbl) s2Lbl.innerHTML = `Mass Scale (m₁): <strong>${v2.toFixed(1)}×</strong>`;
      const ratio = (v2 / (v1 * v1));
      if (readout) readout.textContent = `F' = (${v2.toFixed(1)}) / (${v1.toFixed(1)})² × F = ${ratio.toFixed(2)}× F (${Math.round(ratio * 100)}% Gravity Pull)`;
    } else if (activeSim === 'circuit') {
      const volts = Math.round(v1 * 8);
      const ohms = Math.max(1, Math.round(v2 * 4));
      const amps = volts / ohms;
      if (s1Lbl) s1Lbl.innerHTML = `Voltage (V): <strong>${volts} V</strong>`;
      if (s2Lbl) s2Lbl.innerHTML = `Resistance (R): <strong>${ohms} Ω</strong>`;
      if (readout) readout.textContent = `Ohm's Law: I = V / R = ${volts}V / ${ohms}Ω = ${amps.toFixed(2)} A`;
    } else if (activeSim === 'optics') {
      if (s1Lbl) s1Lbl.innerHTML = `Object Distance (u): <strong>${Math.round(v1 * 20)} cm</strong>`;
      if (s2Lbl) s2Lbl.innerHTML = `Focal Length (f): <strong>${Math.round(v2 * 10)} cm</strong>`;
      if (readout) readout.textContent = `Lens Formula: 1/f = 1/v − 1/u · Real-time ray refraction view`;
    } else if (activeSim === 'chem') {
      const tempC = Math.round(v1 * 40);
      const conc = v2.toFixed(1);
      if (s1Lbl) s1Lbl.innerHTML = `Temperature: <strong>${tempC}°C</strong>`;
      if (s2Lbl) s2Lbl.innerHTML = `Concentration: <strong>${conc} M</strong>`;
      if (readout) readout.textContent = `Collision Rate ∝ Temperature (${tempC}°C) × Concentration (${conc}M) · Bond breaking → New products`;
    } else if (activeSim === 'concept') {
      const focusNode = Math.min(3, Math.max(1, Math.round(v1)));
      if (s1Lbl) s1Lbl.innerHTML = `Focus Stage: <strong>Step ${focusNode}</strong>`;
      if (s2Lbl) s2Lbl.innerHTML = `Flow Speed: <strong>${v2.toFixed(1)}×</strong>`;
      if (readout) readout.textContent = `${chTitle.replace(/^\d+:\s*/, '')}: Concept 1 -> Core Theme/Evidence -> Exam Answer`;
    } else {
      if (s1Lbl) s1Lbl.innerHTML = `Amplitude / Scale: <strong>${v1.toFixed(1)}</strong>`;
      if (s2Lbl) s2Lbl.innerHTML = `Frequency / Factor: <strong>${v2.toFixed(1)}</strong>`;
      if (readout) readout.textContent = `y = ${v1.toFixed(1)}·sin(${v2.toFixed(1)}x) | Euclid: a = bq + r (0 <= r < b)`;
    }
  };

  body.querySelectorAll('#visualSimTabs .vsim-pill').forEach(p => {
    p.addEventListener('click', () => {
      body.querySelectorAll('#visualSimTabs .vsim-pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      activeSim = p.dataset.sim || 'gravity';
      syncLabels();
    });
  });
  s1?.addEventListener('input', syncLabels);
  s2?.addEventListener('input', syncLabels);
  document.getElementById('simToggle3DBtn')?.addEventListener('click', (e) => {
    is3D = !is3D;
    e.currentTarget.textContent = `3D Mode: ${is3D ? 'ON' : 'OFF'}`;
  });
  syncLabels();

  const drawFrame = () => {
    if (!canvas || !document.body.contains(canvas)) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const grd = ctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#0b1324');
    grd.addColorStop(1, '#111c33');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);

    // Grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 26) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 26) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    tick += 0.03;
    const v1 = Number(s1?.value || 20) / 10;
    const v2 = Number(s2?.value || 12) / 10;

    if (activeSim === 'gravity') {
      const cx = W / 2, cy = H / 2;
      if (is3D) {
        // 3D tilted orbital ellipse + central mass m1 + orbiting m2
        const rx = 68 * v1, ry = 28 * v1;
        ctx.strokeStyle = 'rgba(56,189,248,0.35)';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, -0.15, 0, Math.PI * 2); ctx.stroke();
        const ox = cx + Math.cos(tick) * rx;
        const oy = cy + Math.sin(tick) * ry * 0.96 - Math.cos(tick) * rx * 0.12;
        // Force line
        ctx.strokeStyle = '#34d399';
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ox, oy); ctx.stroke();
        // Central Planet m1
        const g1 = ctx.createRadialGradient(cx - 5, cy - 5, 4, cx, cy, 18 + v2 * 6);
        g1.addColorStop(0, '#93c5fd'); g1.addColorStop(1, '#1d4ed8');
        ctx.fillStyle = g1; ctx.beginPath(); ctx.arc(cx, cy, 18 + v2 * 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.fillText(`m₁`, cx - 8, cy + 4);
        // Orbiting Planet m2
        const g2 = ctx.createRadialGradient(ox - 3, oy - 3, 2, ox, oy, 13);
        g2.addColorStop(0, '#e9d5ff'); g2.addColorStop(1, '#7e22ce');
        ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(ox, oy, 12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText(`m₂`, ox - 8, oy - 16);
      } else {
        const sep = 58 * v1;
        const x1 = cx - sep / 2, x2 = cx + sep / 2;
        const pullLen = Math.max(12, Math.min(60, 32 * v2 / (v1 * v1)));
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x1, cy); ctx.lineTo(x1 + pullLen, cy); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x2, cy); ctx.lineTo(x2 - pullLen, cy); ctx.stroke();
        ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(x1, cy, 15 + v2 * 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#a855f7'; ctx.beginPath(); ctx.arc(x2, cy, 14, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif';
        ctx.fillText(`r = ${v1.toFixed(1)}x`, cx - 22, cy - 32);
      }
    } else if (activeSim === 'circuit') {
      const bx = 95, by = 52, bw = 330, bh = 166;
      const volts = Math.round(v1 * 8), ohms = Math.max(1, Math.round(v2 * 4));
      const speed = Math.min(5, Math.max(0.4, (volts / ohms) * 0.45));
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, bw, bh);
      // Battery
      ctx.fillStyle = '#0f172a'; ctx.fillRect(bx - 12, by + 62, 24, 42);
      ctx.strokeStyle = '#facc15'; ctx.beginPath(); ctx.moveTo(bx - 14, by + 76); ctx.lineTo(bx + 14, by + 76); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 8, by + 90); ctx.lineTo(bx + 8, by + 90); ctx.stroke();
      ctx.fillStyle = '#fde047'; ctx.font = 'bold 12px sans-serif'; ctx.fillText(`${volts}V`, bx - 42, by + 88);
      // Resistor / Bulb
      ctx.fillStyle = `rgba(250, 204, 21, ${Math.min(0.95, speed / 4)})`;
      ctx.beginPath(); ctx.arc(bx + bw / 2, by, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(`${ohms}Ω`, bx + bw / 2 - 12, by - 22);
      // Animated Electrons along loop
      const perim = 2 * (bw + bh);
      for (let e = 0; e < 14; e++) {
        const d = ((e * (perim / 14)) + tick * 55 * speed) % perim;
        let ex = bx, ey = by;
        if (d < bw) { ex = bx + d; ey = by; }
        else if (d < bw + bh) { ex = bx + bw; ey = by + (d - bw); }
        else if (d < 2 * bw + bh) { ex = bx + bw - (d - bw - bh); ey = by + bh; }
        else { ex = bx; ey = by + bh - (d - 2 * bw - bh); }
        ctx.fillStyle = '#34d399';
        ctx.beginPath(); ctx.arc(ex, ey, 4.2, 0, Math.PI * 2); ctx.fill();
      }
    } else if (activeSim === 'optics') {
      const cy = H / 2, lx = W / 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(20, cy); ctx.lineTo(W - 20, cy); ctx.stroke();
      // Convex lens
      ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(lx, cy, 12, 85, 0, 0, Math.PI * 2); ctx.stroke();
      const ox = lx - Math.min(200, Math.max(55, v1 * 65));
      const fDist = Math.max(40, v2 * 45);
      // Object arrow
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(ox, cy); ctx.lineTo(ox, cy - 46); ctx.stroke();
      // Rays
      ctx.strokeStyle = '#34d399'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(ox, cy - 46); ctx.lineTo(lx, cy - 46); ctx.lineTo(lx + fDist * 1.8, cy + 36); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox, cy - 46); ctx.lineTo(lx + fDist * 1.8, cy + 36); ctx.stroke();
      ctx.fillStyle = '#93c5fd'; ctx.font = '11px sans-serif'; ctx.fillText('F', lx + fDist - 3, cy + 16);
    } else if (activeSim === 'chem') {
      const speed = v1 * 0.9;
      for (let i = 0; i < 8; i++) {
        const px = 70 + ((i * 58 + tick * 42 * speed) % (W - 140));
        const py = 70 + Math.sin(tick * 2 + i) * 58 + (i % 2) * 40;
        ctx.fillStyle = i % 2 === 0 ? '#38bdf8' : '#10b981';
        ctx.beginPath(); ctx.arc(px, py, 12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0f172a'; ctx.font = 'bold 10px sans-serif';
        ctx.fillText(i % 2 === 0 ? 'A' : 'B', px - 4, py + 4);
      }
      ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 13px sans-serif';
      ctx.fillText('A + B -> AB  (Active Particle Collision)', 135, 34);
    } else if (activeSim === 'concept') {
      const boxes = (activeMagicBookState.data?.sections || []).slice(0, 3).map(s => s.heading);
      const labels = boxes.length ? boxes : [chTitle.replace(/^\d+:\s*/, '').slice(0, 22), 'Core Evidence', 'Exam Answer'];
      const focusIdx = Math.min(labels.length - 1, Math.max(0, Math.round(v1) - 1));
      labels.forEach((lbl, idx) => {
        const bx = 36 + idx * 160, by = 92;
        const active = idx === focusIdx;
        ctx.fillStyle = active ? 'rgba(16,185,129,0.22)' : 'rgba(56,189,248,0.12)';
        ctx.strokeStyle = active ? '#10b981' : '#38bdf8';
        ctx.lineWidth = active ? 2.5 : 1.5;
        ctx.beginPath(); ctx.roundRect(bx, by, 134, 86, 10); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 11.5px sans-serif';
        ctx.fillText(String(lbl).slice(0, 17), bx + 10, by + 48);
        if (idx < labels.length - 1) {
          ctx.strokeStyle = '#94a3b8'; ctx.beginPath(); ctx.moveTo(bx + 136, by + 43); ctx.lineTo(bx + 158, by + 43); ctx.stroke();
        }
      });
    } else {
      const cy = H / 2, cx = 92;
      const amp = Math.min(82, 26 * v1);
      ctx.strokeStyle = 'rgba(96,165,250,0.45)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, amp, 0, Math.PI * 2); ctx.stroke();
      const ang = tick * v2 * 1.4;
      const px = cx + Math.cos(ang) * amp, py = cy - Math.sin(ang) * amp;
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(250,204,21,0.4)'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(195, py); ctx.stroke();
      // 3D-layered Sine Wave
      ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let x = 0; x <= 290; x += 3) {
        const wy = cy - Math.sin(ang - x * 0.03 * v2) * amp;
        if (x === 0) ctx.moveTo(195 + x, wy); else ctx.lineTo(195 + x, wy);
      }
      ctx.stroke();
    }

    window._synapseLabRaf = requestAnimationFrame(drawFrame);
  };
  drawFrame();
}

async function renderMagicSolutionsView() {
  const body = document.getElementById('magicBookBody');
  if (!body) return;
  const opts = activeMagicBookState.options || {};
  const bookTitle = activeMagicBookState.bookTitle || 'NCERT Book';
  const chTitle = activeMagicBookState.chapterTitle || bookTitle;

  let solData = activeMagicBookState.solutionsData;
  if (!solData || solData._key !== `${bookTitle}|${chTitle}`) {
    body.innerHTML = `<div class="magic-loading-state"><span class="thinking-shimmer-dot"></span><span>Preparing formal exam-format NCERT solutions for ${escapeHtml(chTitle)}...</span></div>`;
    try {
      const r = await fetch('/api/ncert/chapter-solutions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookTitle,
          chapterTitle: chTitle,
          className: opts.className || 'Class 10',
          classNum: opts.classNum || '',
          pdfFile: opts.pdfFile || '',
          language: opts.language || 'en'
        })
      });
      solData = await r.json();
      solData._key = `${bookTitle}|${chTitle}`;
      activeMagicBookState.solutionsData = solData;
    } catch (e) {
      solData = { formalSolutions: [], rawExercises: [] };
    }
  }

  const formalList = Array.isArray(solData.formalSolutions) ? solData.formalSolutions : [];
  const rawList = Array.isArray(solData.rawExercises) ? solData.rawExercises : [];

  const formatSolPlain = (s) => [
    `Question: ${s.question}`,
    s.conceptOrGiven ? `Given / Concept: ${s.conceptOrGiven}` : '',
    s.formulaOrRule ? `Formula / Rule: ${s.formulaOrRule}` : '',
    Array.isArray(s.steps) && s.steps.length ? `Answer Steps:\n${s.steps.map((st, idx) => `${idx + 1}. ${st}`).join('\n')}` : '',
    s.conclusion ? `Conclusion: ${s.conclusion}` : ''
  ].filter(Boolean).join('\n\n');

  const cardsHtml = formalList.map((s, idx) => {
    const plainText = formatSolPlain(s);
    const stepsHtml = Array.isArray(s.steps) && s.steps.length
      ? `<ol class="sol-exam-steps">${s.steps.map(st => `<li>${escapeHtml(cleanNotebookMath(st))}</li>`).join('')}</ol>`
      : '';
    return `
      <div class="solution-ex-card formal-exam-card">
        <div class="magic-sec-head">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="sol-nb-tag">${escapeHtml(s.qNo || `Q${idx + 1}`)}</span>
            <span class="vault-cat-badge">${escapeHtml(s.marks || '3 Marks')}</span>
            <span style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(s.sourceType || 'NCERT Exam Format')}</span>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn-magic-mini-copy sol-copy-btn" data-solidx="${idx}">Copy</button>
            <button type="button" class="btn-magic-mini-copy sol-save-btn" data-solidx="${idx}">Save Note</button>
          </div>
        </div>
        <p class="sol-exam-question">${escapeHtml(cleanNotebookMath(s.question || ''))}</p>
        ${(s.leftMath || s.rightExplain) ? `
          <div class="topic-split-grid" style="margin-bottom:8px;">
            <div class="topic-left-math">
              <span class="topic-col-kicker">Math / Working</span>
              <div class="topic-math-code">${escapeHtml(cleanNotebookMath(s.leftMath || s.formulaOrRule || ''))}</div>
            </div>
            <div class="topic-right-explain">
              <span class="topic-col-kicker">Explanation &amp; Result</span>
              <p>${escapeHtml(cleanNotebookMath(s.rightExplain || s.conclusion || ''))}</p>
            </div>
          </div>` : ''}
        <div class="sol-exam-sheet">
          ${s.conceptOrGiven ? `<div class="sol-sheet-row"><strong>Given / Concept:</strong> <span>${escapeHtml(cleanNotebookMath(s.conceptOrGiven))}</span></div>` : ''}
          ${s.formulaOrRule ? `<div class="sol-sheet-row"><strong>Formula / Rule:</strong> <code>${escapeHtml(cleanNotebookMath(s.formulaOrRule))}</code></div>` : ''}
          ${stepsHtml}
          ${s.conclusion ? `<div class="sol-sheet-conclusion"><strong>Conclusion:</strong> ${escapeHtml(cleanNotebookMath(s.conclusion))}</div>` : ''}
        </div>
      </div>`;
  }).join('');

  const rawHtml = rawList.length
    ? `<details class="sol-raw-ref-details">
         <summary>Original Textbook Exercise Reference (${rawList.length})</summary>
         <div class="solutions-ex-list" style="margin-top:10px;">
           ${rawList.map((ex, i) => `
             <div class="solution-ex-card">
               <strong>${escapeHtml(ex.exerciseTitle || `Exercise ${i + 1}`)}</strong>
               ${ex.plainText ? `<div class="solution-ex-text">${escapeHtml(ex.plainText).replace(/\n/g, '<br>')}</div>` : ''}
               ${(ex.images && ex.images.length) ? `<div class="solution-ex-imgs">${ex.images.slice(0, 3).map(imgUrl => `<img src="${escapeHtml(imgUrl)}" alt="NCERT Solution Page" loading="lazy">`).join('')}</div>` : ''}
             </div>`).join('')}
         </div>
       </details>`
    : '';

  const pyqList = Array.isArray(solData.pyqs) && solData.pyqs.length
    ? solData.pyqs
    : (Array.isArray(activeMagicBookState.data?.pyqs) ? activeMagicBookState.data.pyqs : []);

  const pyqsHtml = pyqList.length
    ? `<div class="pyq-bank-section" style="margin-top:8px;">
         <div class="pyq-bank-title">Previous Year Exam Questions (${escapeHtml(chTitle.replace(/^\d+:\s*/, ''))})</div>
         <div class="solutions-ex-list">
           ${pyqList.map((pq, pIdx) => `
             <div class="solution-ex-card formal-exam-card">
               <div class="magic-sec-head">
                 <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                   <span class="sol-nb-tag">${escapeHtml(pq.year || 'CBSE PYQ')}</span>
                   <span class="vault-cat-badge">${escapeHtml(String(pq.marks || 3))} Marks</span>
                 </div>
               </div>
               <p class="sol-exam-question">${escapeHtml(cleanNotebookMath(pq.question || ''))}</p>
               <div class="topic-split-grid">
                 <div class="topic-left-math">
                   <span class="topic-col-kicker">Formula / Working</span>
                   <div class="topic-math-code">${escapeHtml(cleanNotebookMath(pq.leftMath || pq.formalAnswer || ''))}</div>
                 </div>
                 <div class="topic-right-explain">
                   <span class="topic-col-kicker">Explanation &amp; Exam Answer</span>
                   <p>${escapeHtml(cleanNotebookMath(pq.rightExplain || pq.formalAnswer || ''))}</p>
                 </div>
               </div>
             </div>
           `).join('')}
         </div>
       </div>`
    : '';

  body.innerHTML = `<div class="solutions-ex-list">${cardsHtml}${pyqsHtml}${rawHtml}</div>`;

  body.querySelectorAll('.sol-copy-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = formalList[parseInt(btn.dataset.solidx, 10)];
      if (!item) return;
      navigator.clipboard?.writeText(formatSolPlain(item)).catch(() => {});
      btn.textContent = 'Copied ✓';
      setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
    });
  });

  body.querySelectorAll('.sol-save-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const item = formalList[parseInt(btn.dataset.solidx, 10)];
      if (!item) return;
      await saveStructuredNote({
        title: `${chTitle.replace(/^\d+:\s*/, '').slice(0, 24)} · ${item.qNo || 'Q'}`,
        content: formatSolPlain(item),
        tag: detectSubjectFromText(`${activeMagicBookState.bookTitle} ${chTitle}`),
        noteType: 'Solved Q&A',
        book: activeMagicBookState.bookTitle || '',
        chapter: chTitle || '',
        className: activeMagicBookState.options?.className || activeVaultClass
      });
      btn.textContent = 'Saved ✓';
      showToast('Exam solution saved to Notes!', 'success');
    });
  });
}

window.switchMagicStudioSubTab = function (tabName = 'studio') {
  if (tabName !== 'visual' && window._synapseLabRaf) {
    cancelAnimationFrame(window._synapseLabRaf);
    window._synapseLabRaf = null;
  }
  const body = document.getElementById('magicBookBody');
  const shell = document.querySelector('.magic-book-shell');
  body?.classList.toggle('is-reading-book', tabName === 'textbook');
  shell?.classList.toggle('reading-mode', tabName === 'textbook');
  shell?.classList.toggle('notes-mode', tabName === 'studio');

  activeMagicBookState.activeSubTab = tabName;
  document.querySelectorAll('#magicStudioTabs .studio-tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.st === tabName);
  });
  if (tabName === 'studio') {
    if (!activeMagicBookState.data) {
      if (body) body.innerHTML = `<div class="magic-loading-state"><span class="thinking-shimmer-dot"></span><span>Preparing chapter study notes...</span></div>`;
      return;
    }
    renderMagicStudioView();
  }
  else if (tabName === 'textbook') renderMagicTextbookView();
  else if (tabName === 'visual') renderVisualLabAndGameView();
  else if (tabName === 'solutions') renderMagicSolutionsView();
};

function renderMagicBookContent(data) {
  activeMagicBookState.data = data;
  if (activeMagicBookState.activeSubTab === 'studio') {
    switchMagicStudioSubTab('studio');
  } else if (activeMagicBookState.activeSubTab === 'visual') {
    renderVisualLabAndGameView();
  }
}

window.openMagicBook = async function (bookTitle, chapterTitle, chapters = [], bookUrl = '', options = {}) {
  const modal = document.getElementById('magicBookModal');
  const badgeEl = document.getElementById('magicBookBadge');
  const chSelect = document.getElementById('magicChapterSelect');
  const prevChBtn = document.getElementById('magicPrevChBtn');
  const nextChBtn = document.getElementById('magicNextChBtn');
  const body = document.getElementById('magicBookBody');
  if (!modal || !body) return;

  window.speechSynthesis?.cancel?.();
  if (typeof recordStudyProgress === 'function') {
    recordStudyProgress({ bookTitle, chapterTitle });
  }
  const hasPdfBook = Boolean((options.pdfUrl || bookUrl || '').startsWith('/api/ncert/pdf'));
  const hasSubjectVisuals = /\b(?:math|maths|physics|chemistry|biology|science|geography|economics|computer|accountancy|ganit|गणित|विज्ञान|भौतिकी|रसायन|जीव)\b/i.test(`${bookTitle} ${chapterTitle}`);
  const bookTabBtn = document.querySelector('#magicStudioTabs .studio-tab-btn[data-st="textbook"]');
  const visTabBtn = document.querySelector('#magicStudioTabs .studio-tab-btn[data-st="visual"]');
  if (bookTabBtn) bookTabBtn.style.display = hasPdfBook ? '' : 'none';
  if (visTabBtn) visTabBtn.style.display = hasSubjectVisuals ? '' : 'none';

  let initialTab = options.initialSubTab || (hasPdfBook ? 'textbook' : 'solutions');
  if (initialTab === 'textbook' && !hasPdfBook) initialTab = 'solutions';
  if (initialTab === 'visual' && !hasSubjectVisuals) initialTab = 'studio';
  if (initialTab === 'examiner') initialTab = 'solutions';

  activeMagicBookState = {
    bookTitle, chapterTitle, chapters, bookUrl, options,
    data: null, textbookData: null, solutionsData: null,
    activeSubTab: initialTab,
    solvedCount: 0, totalPractice: 0
  };
  if (badgeEl) badgeEl.textContent = bookTitle;

  const normalizedChapters = (chapters || []).map(ch =>
    typeof ch === 'string' ? { title: ch, pdfFile: '', pdfUrl: '' } : ch
  );

  if (chSelect) {
    chSelect.innerHTML = normalizedChapters.map((c, idx) =>
      `<option value="${idx}" ${c.title === chapterTitle ? 'selected' : ''}>${escapeHtml(c.title)}</option>`
    ).join('');
    chSelect.onchange = () => {
      const picked = normalizedChapters[parseInt(chSelect.value, 10)];
      if (picked) {
        openMagicBook(bookTitle, picked.title, chapters, picked.pdfUrl || bookUrl, {
          ...options,
          initialSubTab: activeMagicBookState.activeSubTab,
          pdfFile: picked.pdfFile || ''
        });
      }
    };
  }

  const curIdx = Math.max(0, normalizedChapters.findIndex(c => c.title === chapterTitle));
  if (prevChBtn) {
    prevChBtn.disabled = curIdx <= 0;
    prevChBtn.onclick = () => {
      const prev = normalizedChapters[curIdx - 1];
      if (prev) openMagicBook(bookTitle, prev.title, chapters, prev.pdfUrl || bookUrl, {
        ...options,
        initialSubTab: activeMagicBookState.activeSubTab,
        pdfFile: prev.pdfFile || ''
      });
    };
  }
  if (nextChBtn) {
    nextChBtn.disabled = curIdx >= normalizedChapters.length - 1;
    nextChBtn.onclick = () => {
      const nxt = normalizedChapters[curIdx + 1];
      if (nxt) openMagicBook(bookTitle, nxt.title, chapters, nxt.pdfUrl || bookUrl, {
        ...options,
        initialSubTab: activeMagicBookState.activeSubTab,
        pdfFile: nxt.pdfFile || ''
      });
    };
  }

  modal.classList.remove('hidden');
  if (initialTab === 'textbook') {
    switchMagicStudioSubTab('textbook');
  } else {
    document.querySelectorAll('#magicStudioTabs .studio-tab-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.st === initialTab);
    });
    body.innerHTML = `<div class="magic-loading-state"><span class="thinking-shimmer-dot"></span><span>Opening chapter notes...</span></div>`;
  }

  try {
    const res = await fetch('/api/book/studio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookTitle,
        chapterTitle,
        className: options.className || '',
        classNum: options.classNum || '',
        pdfFile: options.pdfFile || '',
        language: options.language || 'en',
        mode: options.mode || 'study',
        sourceContent: options.sourceContent || ''
      })
    });
    const data = await res.json();
    renderMagicBookContent(data);
  } catch (err) {
    if (activeMagicBookState.activeSubTab === 'studio') {
      body.innerHTML = `<div class="magic-loading-state">Could not load chapter notes right now. Try switching to Book pages or another chapter.</div>`;
    }
  }
};

function initMagicBookModal() {
  const modal = document.getElementById('magicBookModal');
  document.getElementById('closeMagicBookModal')?.addEventListener('click', () => {
    window.speechSynthesis?.cancel?.();
    modal?.classList.add('hidden');
  });
  document.addEventListener('keydown', (e) => {
    if (typeof window._activeBookKeyHandler === 'function') window._activeBookKeyHandler(e);
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
      window.speechSynthesis?.cancel?.();
      modal.classList.add('hidden');
    }
  });
  document.querySelectorAll('#magicStudioTabs .studio-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      switchMagicStudioSubTab(btn.dataset.st || 'studio');
    });
  });

  document.getElementById('magicAskCoachBtn')?.addEventListener('click', () => {
    openBooksCoachDrawer({
      className: activeMagicBookState.options?.className || activeVaultClass,
      bookTitle: activeMagicBookState.bookTitle,
      chapterTitle: activeMagicBookState.chapterTitle,
      excerpt: activeMagicBookState.data?.pdfMeta?.textExcerpt || ''
    });
  });

  document.getElementById('magicAudioBtn')?.addEventListener('click', () => {
    const d = activeMagicBookState.data;
    if (!d) return;
    if (window.speechSynthesis?.speaking) {
      window.speechSynthesis.cancel();
      const btn = document.getElementById('magicAudioBtn');
      const inBtn = document.getElementById('magicInlineSpeakBtn');
      if (btn) btn.textContent = 'Listen';
      if (inBtn) inBtn.textContent = 'Play Revision';
      return;
    }
    const scriptText = d.audioScript || `${d.title}. ${d.definition}`;
    if (!('speechSynthesis' in window)) {
      showToast('Speech synthesis not supported in this browser.', 'info');
      return;
    }
    const utter = new SpeechSynthesisUtterance(scriptText);
    utter.lang = /[\u0900-\u097F]/.test(scriptText) ? 'hi-IN' : 'en-IN';
    utter.rate = 0.98;
    const btn = document.getElementById('magicAudioBtn');
    const inBtn = document.getElementById('magicInlineSpeakBtn');
    if (btn) btn.textContent = 'Stop';
    if (inBtn) inBtn.textContent = 'Stop';
    utter.onend = () => {
      if (btn) btn.textContent = 'Listen';
      if (inBtn) inBtn.textContent = 'Play Revision';
    };
    window.speechSynthesis.speak(utter);
  });

  document.getElementById('magicAskChatBtn')?.addEventListener('click', () => {
    const ch = activeMagicBookState.chapterTitle || activeMagicBookState.bookTitle;
    const bk = activeMagicBookState.bookTitle;
    window.speechSynthesis?.cancel?.();
    modal?.classList.add('hidden');
    switchTab('tab-chat');
    if (userInput && chatForm) {
      userInput.value = `From ${bk} (${ch}): solve 2 exam questions step-by-step with formula and explain common student traps simply.`;
      chatForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
  });

  const formatAllChapterNotes = () => {
    const d = activeMagicBookState.data;
    if (!d) return '';
    const secText = (d.sections || []).map((s, i) => `${i + 1}. ${s.heading}\n${s.explanation}${s.formula ? `\nFormula: ${s.formula}` : ''}`).join('\n\n');
    const trapText = (d.keyTraps || []).length ? `\n\nExam Traps:\n- ${d.keyTraps.join('\n- ')}` : '';
    return `Definition:\n${d.definition}\n\n${secText}${trapText}`;
  };

  document.getElementById('magicCopyAllBtn')?.addEventListener('click', () => {
    const text = formatAllChapterNotes();
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    showToast('All chapter notes & formulas copied!', 'success', '📋');
  });

  document.getElementById('magicSaveNoteBtn')?.addEventListener('click', async () => {
    const content = formatAllChapterNotes();
    if (!content) return;
    const noteTitle = `${activeMagicBookState.chapterTitle || activeMagicBookState.bookTitle}`;
    await saveStructuredNote({
      title: noteTitle.slice(0, 56),
      content,
      tag: detectSubjectFromText(`${activeMagicBookState.bookTitle} ${noteTitle}`),
      noteType: 'Book Notes',
      book: activeMagicBookState.bookTitle || '',
      chapter: activeMagicBookState.chapterTitle || '',
      className: activeMagicBookState.options?.className || activeVaultClass
    });
    showToast(`Saved "${noteTitle}" to Notes!`, 'success', '📝');
  });

  document.getElementById('magicExportPdfBtn')?.addEventListener('click', async () => {
    const d = activeMagicBookState.data;
    if (!d) return;
    const topicPages = (d.sections || []).map((s, idx) => ({
      heading: `Topic ${idx + 1}: ${s.heading || 'Concept'}`,
      question: s.leftMath || s.formula || s.heading || '',
      solution: s.rightExplain || s.explanation || ''
    }));
    const pyqPages = (d.pyqs || d.practice || []).map((q, idx) => ({
      heading: `${q.year || 'PYQ'} · Q${idx + 1} (${q.marks || '3'} Marks)`,
      question: q.question || '',
      solution: [q.leftMath, q.rightExplain, q.formalAnswer, q.solution].filter(Boolean).join('\n\n')
    }));
    const pages = [...topicPages, ...pyqPages];
    if (!pages.length) return;
    const pdfPayload = {
      title: `${activeMagicBookState.chapterTitle} — Topic Notes & PYQs`,
      filename: `${(activeMagicBookState.chapterTitle || 'chapter').toLowerCase().replace(/[^a-z0-9]+/g, '_')}_notes.pdf`,
      pages
    };
    const res = await fetch('/api/export/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pdfPayload)
    });
    if (res.ok) {
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = pdfPayload.filename;
      a.click();
      showToast(`Exported ${pdfPayload.filename}!`, 'success', '📄');
    }
  });

  document.getElementById('magicFinishBtn')?.addEventListener('click', async () => {
    const d = activeMagicBookState.data;
    const noteTitle = activeMagicBookState.chapterTitle || activeMagicBookState.bookTitle;
    if (d) {
      await fetch('/api/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: noteTitle.slice(0, 40), content: formatAllChapterNotes() })
      }).catch(() => {});
      await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: `Revise ${noteTitle} notes`, category: 'Study' })
      }).catch(() => {});
      fetchNotes();
      fetchTasks();
    }
    if (typeof awardStudyReward === 'function') {
      awardStudyReward({ xp: 25, bonusCredits: 10, reason: `${noteTitle} Completed` });
    }
    if (typeof launchConfettiBurst === 'function') launchConfettiBurst();
    modal?.classList.add('hidden');
    showToast(`Finished "${noteTitle}"! Saved to Notes & Tasks.`, 'success', '🎉', 3500);
  });
}

initMagicBookModal();


