import {
  collection,
  deleteDoc,
  doc,
  getAuth,
  getDoc,
  getFirestore,
  initializeApp,
  initializeFirestore,
  onAuthStateChanged,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  sendPasswordResetEmail,
  serverTimestamp,
  setDoc,
  signInWithEmailAndPassword,
  signOut,
  updateDoc,
} from './firebase-bundle.js';

// ===== FIREBASE CONFIG & HELPERS =====
const firebaseConfig = {
  apiKey: 'AIzaSyD7fnh1Mg264Zrqmux-p2168WaTBKEmhGg',
  authDomain: 'together-5729b.firebaseapp.com',
  projectId: 'together-5729b',
  storageBucket: 'together-5729b.firebasestorage.app',
  messagingSenderId: '985516430457',
  appId: '1:985516430457:web:e70ab030c9c6779fdc30a8',
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
let db;
try {
  db = initializeFirestore(firebaseApp, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
} catch {
  db = getFirestore(firebaseApp);
}

const FB_ERRORS_ES = {
  'permission-denied': 'sin permiso',
  unavailable: 'servicio no disponible o sin conexión',
  'deadline-exceeded': 'tiempo de espera agotado',
  'resource-exhausted': 'se alcanzó el límite de uso',
  unauthenticated: 'la sesión ya no es válida',
  'not-found': 'no se encontró',
  'already-exists': 'ya existe',
  'failed-precondition': 'operación no permitida en este momento',
  aborted: 'operación interrumpida',
  cancelled: 'cancelado',
  'invalid-argument': 'datos no válidos',
  internal: 'error interno del servidor',
  unknown: 'error desconocido',
  'data-loss': 'datos dañados',
  'out-of-range': 'valor fuera de rango',
  unimplemented: 'función no disponible',
};

function errEs(err) {
  const code = String(err?.code || '').replace(/^[^/]*\//, '');
  if (FB_ERRORS_ES[code]) return FB_ERRORS_ES[code];
  if (err?.name === 'NotAllowedError') return 'permiso denegado';
  const m = String(err?.message || '');
  return /[áéíóúñ]|tiempo|archivo|pesad|conexión/i.test(m) ? m.slice(0, 160) : 'error inesperado';
}

function writeErrorMessage(err) {
  if (err?.code === 'permission-denied') {
    return 'Firebase rechazó el cambio: tu cuenta no tiene permiso. Las reglas de Firestore deben permitir que ambos editen y eliminen los eventos.';
  }
  return 'No se pudo guardar el cambio en el servidor. Se deshizo en este dispositivo.';
}

function authErrorMessage(err) {
  const code = err?.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-login-credentials/.test(code)) {
    return 'Correo o contraseña incorrectos.';
  }
  if (/invalid-email/.test(code)) return 'El correo no es válido.';
  if (/too-many-requests/.test(code)) {
    return 'Demasiados intentos. Espera unos minutos o usa «¿Olvidaste tu contraseña?».';
  }
  if (/network-request-failed/.test(code)) {
    return 'No hay conexión con Firebase. Revisa tu Internet e intenta de nuevo.';
  }
  if (/user-disabled/.test(code)) return 'Esta cuenta está deshabilitada en Firebase.';
  if (/operation-not-allowed/.test(code)) {
    return 'El acceso con correo y contraseña está desactivado en Firebase.';
  }
  if (/api-key|unauthorized-domain|app-not-authorized|requests-from-referer|app-check/.test(code)) {
    return 'Firebase rechazó este dominio o clave de API. Revisa la configuración en Authentication.';
  }
  return 'No se pudo iniciar sesión. Intenta de nuevo.';
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('tiempo de espera agotado')), ms)),
  ]);
}

async function commitWrite(promise, onQueuedError) {
  let queued = false;
  promise.catch((err) => {
    if (queued && onQueuedError) onQueuedError(writeErrorMessage(err));
  });
  if (!navigator.onLine) {
    queued = true;
    return 'queued';
  }
  const result = await Promise.race([
    promise.then(() => 'ok'),
    new Promise((resolve) => setTimeout(() => resolve('queued'), 8000)),
  ]);
  if (result === 'queued') queued = true;
  return result;
}

// ===== STORAGE KEYS =====
const LS = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch {
      // Ignore storage quota / private mode
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  },
};

const bioEnabledKey = (uid) => `bioEnabled_${uid}`;
const bioCredKey = (uid) => `bioCred_${uid}`;
const seenIdsKey = (uid) => `seenEvents_${uid}`;
const seenSinceKey = (uid) => `seenSince_${uid}`;
const remCfgKey = (uid) => `remCfg_${uid}`;
const msgReadKey = (uid) => `msgRead_${uid}`;
const accentColorKey = (uid) => `accentColor_${uid}`;
const displayNameKey = (uid) => `displayName_${uid}`;

// ===== SVG ICONS =====
const ICON_PATHS = {
  calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="16" y1="2" x2="16" y2="6"/>',
  calendarDays: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"/>',
  layoutGrid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
  cake: '<path d="M3 21h18"/><path d="M4 21v-8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8"/><path d="M4 16c1.7 1 3.3 1 5 0s3.3-1 5 0 3.3 1 5 0"/><path d="M8 11V8"/><path d="M12 11V8"/><path d="M16 11V8"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21.2l7.8-7.7 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  repeat: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  pin: '<path d="M21 10c0 7-9 12-9 12s-9-5-9-12a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2l-.8 1L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3z"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2.2"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/>',
  utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h2a2 2 0 0 0 2-2V2"/><line x1="5" y1="2" x2="5" y2="22"/><path d="M16 2c-1.7 1.5-2 4-2 7 0 1.7 1 2.5 2 2.5V22"/>',
  sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>',
  star: '<polygon points="12 2 15.1 8.6 22 9.3 16.9 14.1 18.2 21 12 17.6 5.8 21 7.1 14.1 2 9.3 8.9 8.6 12 2"/>',
  gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  coffee: '<path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z"/>',
  home: '<path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  dumbbell: '<path d="M6 6v12M18 6v12M3 9v6M21 9v6M6 12h12"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  logOut: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  wifiOff: '<line x1="1" y1="1" x2="23" y2="23"/><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55M5 12.55a10.94 10.94 0 0 1 5.17-2.39M10.71 5.05A16 16 0 0 1 22.58 9M1.42 9a15.91 15.91 0 0 1 4.7-2.88M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/>',
  chevronLeft: '<polyline points="15 18 9 12 15 6"/>',
  chevronRight: '<polyline points="9 18 15 12 9 6"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  share2: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
  pencil: '<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>',
  trash2: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  rotateCcw: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
  link2: '<path d="M15 7h3a5 5 0 0 1 5 5 5 5 0 0 1-5 5h-3m-6 0H6a5 5 0 0 1-5-5 5 5 0 0 1 5-5h3"/><line x1="8" y1="12" x2="16" y2="12"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  fingerprint: '<path d="M2 12C2 6.5 6.5 2 12 2a10 10 0 0 1 8 4"/><path d="M5 19.5C5.5 18 6 15 6 12c0-.7.12-1.37.34-2"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M9 6.8a6 6 0 0 1 9 5.2c0 .47 0 1.17-.02 2"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3" fill="currentColor"/>',
  pause: '<rect x="6" y="4" width="4" height="16" fill="currentColor"/><rect x="14" y="4" width="4" height="16" fill="currentColor"/>',
  volume2: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/>',
  volumeX: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>',
  alertTriangle: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  helpCircle: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
};

const ICON_COLORS = {
  calendar: '#58A6FF',
  cake: '#F778BA',
  heart: '#FF4D6D',
  repeat: '#39D0C0',
  pin: '#3FB950',
  plane: '#79C0FF',
  film: '#A371F7',
  utensils: '#FFA657',
  sparkle: '#E3B341',
  star: '#FFD33D',
  gift: '#7EE787',
  tag: '#8B949E',
  hourglass: '#D29922',
  camera: '#2DD4BF',
  clock: '#6E7BF2',
  chat: '#56B6C2',
  music: '#E879F9',
  coffee: '#C69026',
  home: '#D4A373',
  dumbbell: '#FF6B6B',
};

function svgIcon(name, size = 18, color = 'currentColor') {
  const inner = ICON_PATHS[name] || ICON_PATHS.tag;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0;display:inline-block">${inner}</svg>`;
}

function appIcon(name, size = 18) {
  const k = name && ICON_PATHS[name] ? name : 'tag';
  return svgIcon(k, size, ICON_COLORS[k] || '#8B949E');
}

function escapeHTML(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ===== CONSTANTS & RECURRENCE =====
const DEFAULT_ME = '#3FB950';
const DEFAULT_OTHER = '#F85149';

const BUILTIN_TYPES = [
  { id: 'event', name: 'Evento', ic: 'calendar', repeat: null },
  { id: 'birthday', name: 'Cumpleaños', ic: 'cake', repeat: { unit: 'year', every: 1 } },
  { id: 'anniversary', name: 'Aniversario', ic: 'heart', repeat: { unit: 'year', every: 1 } },
];

const PICK_ICONS = [
  'calendar', 'cake', 'heart', 'sparkle', 'star', 'gift', 'pin', 'plane',
  'film', 'utensils', 'music', 'coffee', 'home', 'dumbbell', 'camera', 'tag',
];

const UNIT_WORDS = {
  day: ['día', 'días'],
  week: ['semana', 'semanas'],
  month: ['mes', 'meses'],
  year: ['año', 'años'],
};

const UNIT_EVERY = {
  day: 'Todos los días',
  week: 'Cada semana',
  month: 'Cada mes',
  year: 'Cada año',
};

const WISH_CATS = {
  place: { icon: 'pin', label: 'Lugar' },
  movie: { icon: 'film', label: 'Película' },
  trip: { icon: 'plane', label: 'Viaje' },
  food: { icon: 'utensils', label: 'Comida' },
  other: { icon: 'sparkle', label: 'Otro' },
};

const THEME_COLORS = [
  { hex: '#3FB950', label: 'Verde' },
  { hex: '#58A6FF', label: 'Azul' },
  { hex: '#FF7B72', label: 'Rojo' },
  { hex: '#D29922', label: 'Naranja' },
  { hex: '#A371F7', label: 'Púrpura' },
  { hex: '#F85149', label: 'Coral' },
];

const MSG_QUICK = ['Pensé en ti', 'Te quiero', 'Buenos días', 'Buenas noches', 'Te extraño', 'Gracias'];
const DAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function keyDate(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function daysBetween(a, b) {
  return Math.round((b.getTime() - a.getTime()) / 864e5);
}

function todayDate() {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

function fmtDate(d, options) {
  return d.toLocaleDateString('es-419', options || { day: 'numeric', month: 'long', year: 'numeric' });
}

function normType(t) {
  return {
    ...t,
    repeat: t.repeat !== undefined ? t.repeat : t.yearly ? { unit: 'year', every: 1 } : null,
  };
}

function allTypes(usersData) {
  const out = BUILTIN_TYPES.slice();
  const seen = new Set(out.map((t) => t.id));
  Object.keys(usersData).forEach((uid) => {
    const list = usersData[uid]?.eventTypes || [];
    list.forEach((t) => {
      if (t && t.id && !seen.has(t.id)) {
        seen.add(t.id);
        out.push({ ...normType(t), owner: uid });
      }
    });
  });
  return out;
}

function typeOf(id, typesList) {
  return typesList.find((t) => t.id === (id || 'event')) || BUILTIN_TYPES[0];
}

function typesOf(ev) {
  if (ev && Array.isArray(ev.types) && ev.types.length) return ev.types;
  return [(ev && ev.type) || 'event'];
}

function periodDays(rp) {
  if (!rp) return 0;
  const map = { day: 1, week: 7, month: 30, year: 365 };
  return (map[rp.unit] || 0) * Math.max(1, rp.every || 1);
}

function sortedTypes(ids, typesList) {
  return ids.map((id) => typeOf(id, typesList)).sort((a, b) => periodDays(b.repeat) - periodDays(a.repeat));
}

function primaryType(ev, typesList) {
  return sortedTypes(typesOf(ev), typesList)[0] || BUILTIN_TYPES[0];
}

function hasRepeat(ev, typesList) {
  return typesOf(ev).some((id) => Boolean(typeOf(id, typesList).repeat));
}

function repeatLabel(rp) {
  if (!rp) return 'Una sola vez';
  const n = rp.every || 1;
  return n === 1 ? UNIT_EVERY[rp.unit] : `Cada ${n} ${UNIT_WORDS[rp.unit][1]}`;
}

function evIconKey(ev) {
  return ev?.icon || null;
}

function occursOn(ev, key, rp) {
  if (!key || !ev.date || key < ev.date) return false;
  if (key === ev.date) return true;
  if (!rp) return false;

  const a = keyDate(ev.date);
  const b = keyDate(key);
  const n = Math.max(1, rp.every || 1);

  if (rp.unit === 'day') return daysBetween(a, b) % n === 0;
  if (rp.unit === 'week') return daysBetween(a, b) % (7 * n) === 0;

  const lastDayTarget = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
  const expectedDay = Math.min(a.getDate(), lastDayTarget);
  if (b.getDate() !== expectedDay) return false;

  const months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (rp.unit === 'month') return months % n === 0;
  if (rp.unit === 'year') {
    return a.getMonth() === b.getMonth() && months % 12 === 0 && (months / 12) % n === 0;
  }
  return false;
}

function makeVirtual(ev, key, ids, typesList) {
  const ts = sortedTypes(ids, typesList);
  return {
    virtual: true,
    id: `v|${ev.id}|${key}`,
    baseId: ev.id,
    origin: ev.date,
    date: key,
    type: ts[0].id,
    types: ts.map((t) => t.id),
    title: ts[0].name,
    notes: '',
    images: [],
    time: null,
    authorUID: ev.authorUID,
  };
}

function eventsOnDay(key, eventsCache, typesList) {
  if (!key) return [];
  const real = eventsCache.filter((ev) => ev.date === key);
  const have = new Set();
  real.forEach((e) => typesOf(e).forEach((id) => have.add(id)));

  const seen = new Set();
  const virt = [];

  eventsCache.forEach((ev) => {
    if (!ev.date || ev.date >= key) return;
    const ids = [];
    typesOf(ev).forEach((id) => {
      if (ids.includes(id) || have.has(id) || seen.has(id)) return;
      const rp = typeOf(id, typesList).repeat;
      if (!rp) return;
      if (occursOn(ev, key, rp)) ids.push(id);
    });
    if (ids.length) {
      ids.forEach((id) => seen.add(id));
      virt.push(makeVirtual(ev, key, ids, typesList));
    }
  });

  return [...real, ...virt];
}

function nextOccurrence(ev, from, typesList) {
  const fk = dateKey(from);
  if (ev.date >= fk) return keyDate(ev.date);
  const rps = typesOf(ev).map((id) => typeOf(id, typesList).repeat).filter(Boolean);
  if (!rps.length) return null;
  for (let i = 1; i <= 400; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const k = dateKey(d);
    if (rps.some((rp) => occursOn(ev, k, rp))) return d;
  }
  return null;
}

function originFor(o, key, eventsCache, typesList) {
  if (o.origin) return o.origin;
  const ids = typesOf(o).filter((id) => Boolean(typeOf(id, typesList).repeat));
  let best = o.date;
  eventsCache.forEach((e) => {
    if (e.id === o.id || !e.date || e.date >= best) return;
    if (ids.some((id) => typesOf(e).includes(id) && occursOn(e, key, typeOf(id, typesList).repeat))) {
      best = e.date;
    }
  });
  return best;
}

function computeReminders(cfg, eventsCache, typesList) {
  const today = todayDate();
  const out = [];
  const seen = new Set();

  if (cfg.yearly) {
    for (let i = 0; i <= cfg.days; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
      const key = dateKey(d);
      eventsOnDay(key, eventsCache, typesList).forEach((o) => {
        if (!hasRepeat(o, typesList)) return;
        const baseId = o.baseId || o.id;
        const sk = `${typesOf(o).join(',')}|${baseId}`;
        if (seen.has(sk)) return;
        seen.add(sk);
        const p = primaryType(o, typesList);
        out.push({
          ev: o,
          diff: i,
          date: d,
          kind: p.repeat?.unit === 'year' ? 'yearly' : 'recurring',
          years: d.getFullYear() - keyDate(originFor(o, key, eventsCache, typesList)).getFullYear(),
        });
      });
    }
  }

  eventsCache.forEach((ev) => {
    if (!ev.date || hasRepeat(ev, typesList)) return;
    const [y, m, d] = ev.date.split('-').map(Number);
    const hasMedia = Boolean(ev.images && ev.images.length);
    const diff = daysBetween(today, new Date(y, m - 1, d));
    if (diff >= 0 && diff <= cfg.days) {
      if (cfg.upcoming) {
        out.push({
          ev,
          diff,
          date: new Date(y, m - 1, d),
          kind: 'upcoming',
          pending: diff === 0 && !hasMedia,
        });
      }
    } else if (diff < 0 && cfg.memories && m - 1 === today.getMonth() && d === today.getDate()) {
      out.push({
        ev,
        diff: 0,
        date: today,
        kind: 'memory',
        years: today.getFullYear() - y,
      });
    }
  });

  return out.sort((a, b) => a.diff - b.diff);
}

function findNextReminder(eventsCache, typesList) {
  const now = todayDate();
  for (let i = 0; i <= 400; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const o = eventsOnDay(dateKey(d), eventsCache, typesList)[0];
    if (o) return { o, d, i };
  }
  return null;
}

function milestonesFor(s) {
  const m = new Map();
  for (let n = 100; n <= 12000; n += 100) {
    m.set(n, { n, label: `${n} días juntos`, icon: 'sparkle' });
  }
  for (let y = 1; y <= 40; y++) {
    const n = daysBetween(s, new Date(s.getFullYear() + y, s.getMonth(), s.getDate()));
    m.set(n, { n, label: y === 1 ? '1 año juntos' : `${y} años juntos`, icon: 'heart' });
  }
  return [...m.values()].sort((a, b) => a.n - b.n);
}

function createdMs(ev) {
  const c = ev?.createdAt;
  if (!c) return 0;
  if (typeof c === 'number') return c;
  if (typeof c.toMillis === 'function') return c.toMillis();
  if (typeof c.seconds === 'number') return c.seconds * 1000;
  return 0;
}

// ===== MEDIA PROCESSING & CACHING =====
const THUMB_SIZE = 560;
const MEDIA_CHUNK = 512000;
const INLINE_MAX = 120000;
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;

const isBig = (m) => Boolean(m && typeof m === 'object' && m.big === true);
const mediaSrc = (m) => (!m ? '' : typeof m === 'object' ? (m.big === true ? m.thumb || '' : m.data || '') : m);
const isImageMedia = (m) => !(m && typeof m === 'object' && m.type === 'video');
const chunkId = (id, i) => `mc_${id}_${i}`;
const newMediaId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function hashStr(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const keyCache = new WeakMap();
function mediaKey(m) {
  if (m && isBig(m) && m.id) return `big|${m.id}`;
  if (m && typeof m === 'object') {
    let k = keyCache.get(m);
    if (!k) {
      const d = mediaSrc(m) || '';
      k = `${d.length}|${hashStr(d)}`;
      keyCache.set(m, k);
    }
    return k;
  }
  const d = m || '';
  return `${d.length}|${hashStr(d)}`;
}

function estimateSerializedMediaBytes(items) {
  let bytes = 0;
  for (const m of items) {
    if (typeof m === 'string') bytes += m.length + 4;
    else if (m.blob) bytes += 160 + (m.thumb ? m.thumb.length : 0);
    else bytes += JSON.stringify(m).length;
  }
  return bytes;
}

const thumbMem = new Map();
const thumbInflight = new Map();
const fullMem = new Map();
const fullInflight = new Map();

function clearMediaMemoryCaches() {
  thumbMem.forEach((url) => {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  });
  thumbMem.clear();
  fullMem.forEach((url) => {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  });
  fullMem.clear();
}

const thumbDB = {
  p: null,
  open() {
    if (!this.p) {
      this.p = new Promise((resolve) => {
        try {
          const r = indexedDB.open('together-cache-v3', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('thumbs');
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.p;
  },
  async get(key) {
    const d = await this.open();
    if (!d) return null;
    return new Promise((resolve) => {
      try {
        const q = d.transaction('thumbs').objectStore('thumbs').get(key);
        q.onsuccess = () => resolve(q.result || null);
        q.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  },
  async put(key, blob) {
    const d = await this.open();
    if (!d) return;
    try {
      d.transaction('thumbs', 'readwrite').objectStore('thumbs').put(blob, key);
    } catch {
      // Ignore
    }
  },
};

let thumbActive = 0;
const thumbHigh = [];
const thumbLow = [];

function runThumbJob(job, low) {
  return new Promise((resolve) => {
    (low ? thumbLow : thumbHigh).push({ job, resolve, low });
    pumpThumbs();
  });
}

function pumpThumbs() {
  while (thumbActive < 2 && (thumbHigh.length || (thumbLow.length && thumbActive === 0))) {
    const t = thumbHigh.length ? thumbHigh.shift() : thumbLow.shift();
    thumbActive++;
    const start = () =>
      t
        .job()
        .then(t.resolve, () => t.resolve(null))
        .finally(() => {
          thumbActive--;
          pumpThumbs();
        });
    if (t.low && 'requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 2000 });
    else start();
  }
}

function blobToDataURL(b) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result || ''));
    r.onerror = rej;
    r.readAsDataURL(b);
  });
}

function videoPoster(src) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    let url = null;
    let done = false;
    const cleanup = () => {
      v.removeAttribute('src');
      v.load();
      if (url) URL.revokeObjectURL(url);
    };
    const fail = (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cleanup();
      reject(e instanceof Error ? e : new Error('video no legible'));
    };
    const timer = setTimeout(() => fail(new Error('tiempo agotado al leer el video')), 25000);
    const draw = () => {
      if (done) return;
      try {
        if (!v.videoWidth || !v.videoHeight) return fail();
        const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * k);
        c.height = Math.round(v.videoHeight * k);
        c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(
          (b) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            cleanup();
            if (b) resolve(b);
            else reject(new Error('sin imagen'));
          },
          'image/jpeg',
          0.72
        );
      } catch (e) {
        fail(e);
      }
    };
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.onerror = () => fail();
    v.onloadeddata = () => {
      const t = Number.isFinite(v.duration) && v.duration > 0 ? Math.min(1, v.duration / 3) : 0;
      if (t > 0) v.currentTime = t;
      else draw();
    };
    v.onseeked = draw;
    if (src instanceof Blob) {
      url = URL.createObjectURL(src);
      v.src = url;
    } else {
      v.src = src;
    }
  });
}

async function makeThumbBlob(media) {
  if (!isImageMedia(media)) {
    const src = isBig(media) ? await fullUrlFor(media) : mediaSrc(media);
    return videoPoster(src);
  }
  const src = mediaSrc(media);
  if (!src) return null;
  const blob = await (await fetch(src)).blob();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let bmp = null;
  try {
    bmp = await createImageBitmap(blob, { resizeWidth: THUMB_SIZE, resizeQuality: 'high' });
  } catch {
    bmp = null;
  }

  if (bmp) {
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    ctx.drawImage(bmp, 0, 0);
    bmp.close?.();
  } else {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const k = Math.min(1, THUMB_SIZE / img.naturalWidth);
      canvas.width = Math.round(img.naturalWidth * k);
      canvas.height = Math.round(img.naturalHeight * k);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
}

function peekThumb(media) {
  if (media && typeof media === 'object' && media.thumb) return media.thumb;
  return thumbMem.get(mediaKey(media)) || null;
}

function thumbFor(media, low = false) {
  if (media && typeof media === 'object' && media.thumb) return Promise.resolve(media.thumb);
  const key = mediaKey(media);
  const mem = thumbMem.get(key);
  if (mem) return Promise.resolve(mem);
  const inflight = thumbInflight.get(key);
  if (inflight) return inflight;

  const p = (async () => {
    let blob = await thumbDB.get(key);
    if (!blob) {
      blob = await runThumbJob(() => makeThumbBlob(media), low);
      if (blob) await thumbDB.put(key, blob);
    }
    const url = blob ? URL.createObjectURL(blob) : mediaSrc(media);
    if (url) thumbMem.set(key, url);
    return url;
  })().finally(() => thumbInflight.delete(key));

  thumbInflight.set(key, p);
  return p;
}

async function loadBigBlob(m) {
  const n = m.n || 0;
  if (!m.id || n <= 0) throw new Error('archivo incompleto');
  const parts = new Array(n);
  for (let s = 0; s < n; s += 6) {
    await Promise.all(
      Array.from({ length: Math.min(6, n - s) }, async (_, k) => {
        const i = s + k;
        const snap = await getDoc(doc(db, 'events', chunkId(m.id, i)));
        if (!snap.exists()) throw new Error('archivo incompleto');
        const bin = atob(String(snap.data().d || ''));
        const u = new Uint8Array(bin.length);
        for (let j = 0; j < bin.length; j++) u[j] = bin.charCodeAt(j);
        parts[i] = u;
      })
    );
  }
  return new Blob(parts, { type: m.mime || 'application/octet-stream' });
}

async function fullUrlFor(media) {
  if (media && typeof media === 'object' && media.blob) {
    const key = mediaKey(media);
    const cached = fullMem.get(key);
    if (cached) return cached;
    const url = URL.createObjectURL(media.blob);
    fullMem.set(key, url);
    return url;
  }

  const key = mediaKey(media);
  if (fullMem.has(key)) {
    const u = fullMem.get(key);
    fullMem.delete(key);
    fullMem.set(key, u);
    return u;
  }
  const inflight = fullInflight.get(key);
  if (inflight) return inflight;

  const p = (async () => {
    const blob = isBig(media) ? await loadBigBlob(media) : await (await fetch(mediaSrc(media))).blob();
    const url = URL.createObjectURL(blob);
    fullMem.set(key, url);
    while (fullMem.size > 6) {
      const oldest = fullMem.entries().next().value;
      if (!oldest) break;
      fullMem.delete(oldest[0]);
      URL.revokeObjectURL(oldest[1]);
    }
    return url;
  })().finally(() => fullInflight.delete(key));

  fullInflight.set(key, p);
  return p;
}

const isHeic = (f) => /heic|heif/i.test(f.type || '') || /\.(heic|heif)$/i.test(f.name || '');

let heicScriptPromise = null;
function loadHeic2Any() {
  if (window.heic2any) return Promise.resolve(window.heic2any);
  if (!heicScriptPromise) {
    heicScriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';
      s.onload = () => (window.heic2any ? resolve(window.heic2any) : reject(new Error('heic2any unavailable')));
      s.onerror = () => reject(new Error('No se pudo cargar el conversor HEIC'));
      document.head.appendChild(s);
    });
  }
  return heicScriptPromise;
}

async function heicToJpeg(file) {
  const conv = await loadHeic2Any();
  const out = await conv({ blob: file, toType: 'image/jpeg', quality: 0.92 });
  const blob = Array.isArray(out) ? out[0] : out;
  return new File([blob], `${(file.name || 'foto').replace(/\.(heic|heif)$/i, '')}.jpg`, {
    type: 'image/jpeg',
  });
}

async function makeAvatarDataURL(file) {
  let f = file;
  if (isHeic(f)) f = await heicToJpeg(f);
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const S = 256;
    const sw = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    c.getContext('2d')?.drawImage(
      img,
      (img.naturalWidth - sw) / 2,
      (img.naturalHeight - sw) / 2,
      sw,
      sw,
      0,
      0,
      S,
      S
    );
    return c.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function fileToDataURL(file, type) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve({ data: String(e.target?.result || ''), type });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function resizeImage(file, maxSize = 2400, quality = 0.85) {
  let f = file;
  if (isHeic(f)) {
    try {
      f = await heicToJpeg(f);
    } catch (e) {
      throw new Error(e?.message || 'No se pudo convertir la foto HEIC. Cámbiala a JPG en tu cámara.');
    }
  }
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const draw = (max, q) => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      return c;
    };
    const canvas = draw(maxSize, quality);
    const data = canvas.toDataURL('image/jpeg', quality);
    if (data.length <= INLINE_MAX) return { data, type: 'image' };
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
    if (!blob) throw new Error('No se pudo procesar la foto');
    const thumb = draw(THUMB_SIZE, 0.8).toDataURL('image/jpeg', 0.8);
    return { type: 'image', big: true, id: newMediaId(), blob, mime: 'image/jpeg', thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function processMedia(file) {
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/') || isHeic(file);
  if (!isVideo && !isImage) throw new Error('Solo se aceptan fotos y videos');

  if (isVideo) {
    if (file.size > MAX_VIDEO_BYTES) throw new Error('Video muy pesado (máx. 60 MB)');
    let thumb = '';
    try {
      thumb = await blobToDataURL(await videoPoster(file));
    } catch {
      thumb = '';
    }
    if (file.size <= 90 * 1024) {
      const v = await fileToDataURL(file, 'video');
      return thumb ? { ...v, thumb } : v;
    }
    const big = {
      type: 'video',
      big: true,
      id: newMediaId(),
      blob: file,
      mime: file.type || 'video/mp4',
    };
    if (thumb) big.thumb = thumb;
    return big;
  }
  return resizeImage(file, 2400, 0.85);
}

function blobChunkB64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result || '').split(',')[1] || '');
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}

async function putChunk(id, i, d, authorUID) {
  let last;
  for (let t = 0; t < 3; t++) {
    try {
      await withTimeout(setDoc(doc(db, 'events', chunkId(id, i)), { d, m: id, i, authorUID }), 60000);
      return;
    } catch (e) {
      last = e;
      if (e?.code === 'permission-denied') break;
      await new Promise((r) => setTimeout(r, 800 * (t + 1)));
    }
  }
  throw last;
}

async function compressToInline(blob, maxChars) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const steps = [
      [1800, 0.72],
      [1600, 0.65],
      [1400, 0.58],
      [1200, 0.5],
      [1000, 0.45],
      [800, 0.4],
    ];
    for (const [mx, q] of steps) {
      const k = Math.min(1, mx / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', q);
      if (d.length <= maxChars) return { data: d, type: 'image' };
    }
    throw new Error('La foto no se pudo comprimir lo suficiente');
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function uploadBig(item, authorUID, onStep) {
  if (!item.blob || !item.id) throw new Error('Archivo inválido');
  const n = Math.ceil(item.blob.size / MEDIA_CHUNK);
  for (let start = 0; start < n; start += 3) {
    await Promise.all(
      Array.from({ length: Math.min(3, n - start) }, async (_, k) => {
        const i = start + k;
        const d = await blobChunkB64(item.blob.slice(i * MEDIA_CHUNK, (i + 1) * MEDIA_CHUNK));
        await putChunk(item.id, i, d, authorUID);
        if (onStep) onStep();
      })
    );
  }
  const ref = { type: item.type, big: true, id: item.id, n, mime: item.mime };
  if (item.thumb) ref.thumb = item.thumb;
  return ref;
}

async function deleteBigMedia(list) {
  if (!list || !list.length) return;
  const tasks = [];
  list.forEach((m) => {
    if (!isBig(m) || !m.id || !m.n) return;
    for (let i = 0; i < m.n; i++) {
      tasks.push(deleteDoc(doc(db, 'events', chunkId(m.id, i))).catch(() => {}));
    }
  });
  await Promise.allSettled(tasks);
}

function cleanupRemovedBig(oldList, newList) {
  const keep = new Set((newList || []).filter((m) => isBig(m) && m.id).map((m) => m.id));
  const removed = (oldList || []).filter((m) => isBig(m) && m.id && !keep.has(m.id));
  void deleteBigMedia(removed);
}

// ===== POLAROID SHARE CARD GENERATOR =====
function iconImage(k, color, px) {
  return new Promise((res, rej) => {
    const inner = ICON_PATHS[k] || ICON_PATHS.camera;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

function wrapLines(g, text, maxW, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  let i = 0;
  for (; i < words.length; i++) {
    const t = cur ? `${cur} ${words[i]}` : words[i];
    if (g.measureText(t).width > maxW && cur) {
      lines.push(cur);
      cur = words[i];
      if (lines.length === maxLines) {
        cur = '';
        break;
      }
    } else {
      cur = t;
    }
  }
  if (cur && lines.length < maxLines) {
    lines.push(cur);
    i = words.length;
  }
  if (i < words.length && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && g.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

function rrect(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
}

function drawStringLights(g, W, H) {
  const strings = [
    [-30, 35, W + 30, 50, W / 2, 175, 15],
    [-30, 120, W + 30, 80, W / 2, 250, 15],
    [-30, H - 250, W + 30, H - 150, W / 2, H - 20, 15],
  ];
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 16; i++) {
    const x = (i * 197 + 80) % W;
    const y = 40 + ((i * 131) % (H - 80));
    const r = 18 + (i % 4) * 9;
    const b = g.createRadialGradient(x, y, 0, x, y, r);
    b.addColorStop(0, 'rgba(255,205,120,0.16)');
    b.addColorStop(1, 'rgba(255,205,120,0)');
    g.fillStyle = b;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
  }
  g.restore();

  const pt = (st, t) => {
    const u = 1 - t;
    return [u * u * st[0] + 2 * u * t * st[4] + t * t * st[2], u * u * st[1] + 2 * u * t * st[5] + t * t * st[3]];
  };

  strings.forEach((st) => {
    g.save();
    g.strokeStyle = 'rgba(20,20,22,0.95)';
    g.lineWidth = 3;
    g.beginPath();
    for (let k = 0; k <= 40; k++) {
      const [x, y] = pt(st, k / 40);
      if (k) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();

    for (let i = 0; i <= st[6]; i++) {
      const [x, y0] = pt(st, i / st[6]);
      const y = y0 + 14;
      g.fillStyle = '#1b1b1e';
      g.fillRect(x - 4, y0, 8, 10);
      g.globalCompositeOperation = 'lighter';
      const h = g.createRadialGradient(x, y, 0, x, y, 62);
      h.addColorStop(0, 'rgba(255,214,140,0.55)');
      h.addColorStop(0.35, 'rgba(255,190,100,0.18)');
      h.addColorStop(1, 'rgba(255,170,80,0)');
      g.fillStyle = h;
      g.beginPath();
      g.arc(x, y, 62, 0, 7);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      const c = g.createRadialGradient(x, y, 0, x, y, 11);
      c.addColorStop(0, '#FFFFFF');
      c.addColorStop(0.6, '#FFEBC0');
      c.addColorStop(1, '#FFD28A');
      g.fillStyle = c;
      g.beginPath();
      g.arc(x, y, 11, 0, 7);
      g.fill();
    }
    g.restore();
  });
}

async function makeCardBlob(ev, pick) {
  try {
    await document.fonts.load('700 64px Fraunces');
  } catch {
    // Ignore font preload failure
  }
  const W = 1080;
  const H = 1350;
  const media = pick || (ev.images || []).find(isImageMedia);
  let img = null;
  if (media) {
    try {
      img = new Image();
      img.src = await fullUrlFor(media);
      await img.decode();
    } catch {
      img = null;
    }
  }

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const mine = ev.authorUID === state.currentUID;
  const css = getComputedStyle(document.documentElement);
  const accent = (css.getPropertyValue(mine ? '--accent-me' : '--accent-other') || '#3FB950').trim();
  const typesList = allTypes(state.usersData);
  const t = primaryType(ev, typesList);
  const tnames = typesOf(ev).map((id) => typeOf(id, typesList)).filter((x) => x.id !== 'event');
  const serif = "'Fraunces', Georgia, serif";
  const sans = "'Plus Jakarta Sans', -apple-system, sans-serif";

  g.fillStyle = '#06080A';
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, 360, 80, W / 2, 360, 980);
  glow.addColorStop(0, accent);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.save();
  g.globalAlpha = 0.4;
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);
  g.restore();
  drawStringLights(g, W, H);

  const pad = 48;
  const PS = 804;
  const MAXH = 880;
  const MINW = 420;
  const CAP = 300;
  let pw = PS;
  let ph = PS;
  if (img) {
    const r = img.naturalHeight / img.naturalWidth;
    pw = PS;
    if (pw * r > MAXH) pw = MAXH / r;
    pw = Math.max(pw, MINW);
    ph = pw * r;
  }
  const cw = pw + 2 * pad;
  const ch = pad + ph + CAP;
  const cx = Math.round((W - cw) / 2);
  const cy = Math.max(40, Math.round((H - ch) / 2) - 10);
  const centerX = cx + cw / 2;

  g.save();
  g.translate(centerX, cy + ch / 2);
  g.rotate(-0.022);
  g.translate(-centerX, -(cy + ch / 2));
  g.shadowColor = 'rgba(0,0,0,.6)';
  g.shadowBlur = 50;
  g.shadowOffsetY = 24;
  g.fillStyle = '#F4F1EA';
  rrect(g, cx, cy, cw, ch, 10);
  g.fill();
  g.shadowColor = 'transparent';

  const px = cx + pad;
  const py = cy + pad;
  if (img) {
    g.drawImage(img, px, py, pw, ph);
  } else {
    const gr = g.createLinearGradient(px, py, px + pw, py + ph);
    gr.addColorStop(0, accent);
    gr.addColorStop(1, '#161B22');
    g.fillStyle = gr;
    g.fillRect(px, py, pw, ph);
    const ic = await iconImage(evIconKey(ev) || t.ic || 'camera', '#ffffff', 280);
    g.drawImage(ic, centerX - 140, py + ph / 2 - 140, 280, 280);
  }

  g.textAlign = 'center';
  const maxW = cw - 2 * pad;
  let y = py + ph + 60;
  if (tnames.length) {
    g.font = `600 28px ${sans}`;
    g.fillStyle = accent;
    g.fillText(tnames.map((x) => x.name).join(' · ').toUpperCase(), centerX, y);
    y += 14;
  }
  g.font = `700 56px ${serif}`;
  g.fillStyle = '#1A1D23';
  const tl = wrapLines(g, ev.title, maxW, 2);
  tl.forEach((ln) => {
    y += 62;
    g.fillText(ln, centerX, y);
  });
  g.font = `400 30px ${sans}`;
  g.fillStyle = '#6B7280';
  const dt = new Date(`${ev.date}T00:00:00`).toLocaleDateString('es-419', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  y += 46;
  g.fillText(dt + (ev.time ? `  ·  ${ev.time}` : ''), centerX, y);
  if (ev.notes && tl.length < 2 && y + 44 < cy + ch - 20) {
    g.font = `400 28px ${sans}`;
    g.fillStyle = '#4B5563';
    y += 44;
    g.fillText(wrapLines(g, ev.notes, maxW, 1)[0] || '', centerX, y);
  }
  g.restore();

  g.textAlign = 'left';
  g.font = `700 44px ${serif}`;
  g.fillStyle = accent;
  g.fillText('Together', 90, H - 55);
  const author = state.usersData[ev.authorUID]?.displayName;
  if (author) {
    g.font = `400 32px ${sans}`;
    g.fillStyle = '#8B949E';
    g.textAlign = 'right';
    g.fillText(author, W - 90, H - 57);
  }

  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('sin imagen'))), 'image/jpeg', 0.92)
  );
}

async function downloadFiles(files) {
  for (const f of files) {
    const url = URL.createObjectURL(f);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    await new Promise((r) => setTimeout(r, 350));
  }
  showToast(files.length > 1 ? 'Archivos descargados' : 'Descargado');
}

async function shareFile(file, title) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title });
    return;
  }
  await downloadFiles([file]);
}

async function shareAsLink(ev) {
  const dt = new Date(`${ev.date}T00:00:00`).toLocaleDateString('es-419', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const text = `${ev.title} · ${dt}${ev.time ? ` · ${ev.time}` : ''}${ev.notes ? `\n${ev.notes}` : ''}`;
  const shareUrl = window.location.href.split('#')[0];
  try {
    if (!navigator.share) throw new Error('sin share');
    await navigator.share({ title: ev.title, text, url: shareUrl });
  } catch (err) {
    if (err?.name === 'AbortError') return;
    try {
      await navigator.clipboard.writeText(`${text}\n${shareUrl}`);
      showToast('Texto y enlace copiados');
    } catch {
      await appAlert(`${text}\n${shareUrl}`);
    }
  }
}

async function executeShareMode(mode) {
  const pending = state.sharePending;
  state.sharePending = null;
  closeShareModeSheet();
  if (!pending || !state.currentUID) return;
  const { ev, items } = pending;

  if (mode === 'link') {
    await shareAsLink(ev);
    return;
  }

  const many = items.length > 1;
  const files = [];
  try {
    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      const n = many ? `-${i + 1}` : '';
      showToast(many ? `Preparando ${i + 1} de ${items.length}…` : 'Preparando…', 2500);
      if (!m || isImageMedia(m)) {
        const blob = await makeCardBlob(ev, m);
        files.push(new File([blob], `together-${ev.date}${n}.jpg`, { type: 'image/jpeg' }));
      } else {
        const blob = await (await fetch(await fullUrlFor(m))).blob();
        const type = blob.type || (typeof m === 'object' ? m.mime : '') || 'video/mp4';
        const ext = type.includes('webm') ? 'webm' : type.includes('quicktime') ? 'mov' : 'mp4';
        files.push(new File([blob], `together-${ev.date}${n}.${ext}`, { type }));
      }
    }
  } catch (err) {
    await appAlert(`No se pudo preparar el archivo.\n\nMotivo: ${err?.message || 'error inesperado'}`, 'error');
    return;
  }

  if (mode === 'save') {
    await downloadFiles(files);
    return;
  }

  try {
    if (navigator.canShare && navigator.canShare({ files })) {
      await navigator.share({ files, title: ev.title });
      return;
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
  }
  await downloadFiles(files);
}

// ===== WEBAUTHN BIOMETRICS =====
function bufToB64u(buf) {
  let bin = '';
  new Uint8Array(buf).forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64uToBuf(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr.buffer;
}

async function isBiometricAvailable() {
  try {
    return Boolean(
      window.isSecureContext &&
        window.PublicKeyCredential &&
        (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    );
  } catch {
    return false;
  }
}

async function registerBiometric(uid, email) {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Together' },
      user: {
        id: new TextEncoder().encode(uid),
        name: email,
        displayName: email,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'discouraged',
      },
      attestation: 'none',
      timeout: 60000,
    },
  });
  if (!cred) throw new Error('no-credential');
  LS.set(bioCredKey(uid), bufToB64u(cred.rawId));
}

async function verifyBiometric(uid) {
  const id = LS.get(bioCredKey(uid));
  if (!id) throw new Error('no-credential');
  await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: 'public-key', id: b64uToBuf(id) }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
}

// ===== GLOBAL APPLICATION STATE =====
const state = {
  authInitialized: false,
  user: null,
  currentUID: '',
  bioLocked: false,
  activeTab: 'month-view',
  currentDate: new Date(),
  slideAnim: null,
  eventsCache: [],
  eventsMap: new Map(),
  eventsReady: false,
  usersData: {},
  socialDocs: [],
  seenIds: new Set(),
  seenSince: 0,
  remCfg: { enabled: true, days: 14, yearly: true, upcoming: true, memories: true },
  remindersAutoShown: false,
  hiddenAt: 0,
  socialKnownIds: new Set(),
  unsubs: [],
  fallbackTimer: null,
  // Feed state
  feedGroupBy: LS.get('feedGroupBy') === 'year' ? 'year' : 'month',
  feedQuery: '',
  feedAuthor: 'all',
  feedLimit: 12,
  feedSeenCandidates: new Set(),
  // Home & Wish state
  editingSince: false,
  wishCat: 'place',
  // Modals / Drafts
  selectedDay: null,
  daySeenOnOpen: new Set(),
  evDraft: null,
  evSaving: false,
  tcState: { ic: 'gift', unit: 'year', every: 1 },
  photoShareEvent: null,
  photoSelectedIdx: new Set(),
  sharePending: null,
  // Lightbox
  lbList: null,
  lbIndex: 0,
  lbZoom: { s: 1, x: 0, y: 0 },
  // PWA Install
  deferredPrompt: null,
};

// ===== DOM REFERENCES =====
const $ = (id) => document.getElementById(id);

// Hydrate static [data-ico] placeholders
function hydrateStaticIcons() {
  document.querySelectorAll('[data-ico]').forEach((el) => {
    const size = Number(el.dataset.icoSize || 18);
    el.innerHTML = svgIcon(el.dataset.ico, size);
  });
}

// ===== TOAST & DIALOG QUEUE =====
let toastTimer = null;
function showToast(msg, ms = 3500) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

let dialogQueue = Promise.resolve();
let activeDialogResolve = null;

function normWord(t) {
  return String(t || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

function showDialog(message, opts = {}) {
  const run = () =>
    new Promise((resolve) => {
      const backdrop = $('app-dialog');
      const icoEl = $('dialog-icon');
      const msgEl = $('dialog-message');
      const wordEl = $('dialog-word');
      const cancelBtn = $('dialog-cancel');
      const okBtn = $('dialog-ok');

      let type = opts.type;
      if (!type) {
        if (opts.cancelText) type = opts.danger ? 'danger' : 'question';
        else if (/^(Error|No se pudo)/.test(message)) type = 'error';
        else if (/(actualizad|guardad|activad|eliminad|enviamos)/i.test(message)) type = 'success';
        else if (/^(Sin conexión|Las fotos|Este dispositivo)/.test(message)) type = 'warning';
        else type = 'info';
      }
      if (opts.cancelText && opts.danger) type = 'danger';

      const iconColor =
        type === 'success'
          ? '#3FB950'
          : type === 'error' || type === 'danger'
            ? '#F85149'
            : type === 'warning'
              ? '#D29922'
              : 'var(--accent-me)';

      const iconName =
        type === 'success'
          ? 'check'
          : type === 'error'
            ? 'x'
            : type === 'warning' || type === 'danger'
              ? 'alertTriangle'
              : type === 'question'
                ? 'helpCircle'
                : 'info';

      icoEl.style.background = `color-mix(in srgb, ${iconColor} 16%, transparent)`;
      icoEl.style.color = iconColor;
      icoEl.innerHTML = svgIcon(iconName, 26);

      msgEl.textContent = message;

      const reqWord = opts.requireWord || '';
      wordEl.value = '';
      if (reqWord) {
        wordEl.placeholder = `Escribe ${reqWord}`;
        wordEl.classList.remove('hidden');
        okBtn.disabled = true;
      } else {
        wordEl.classList.add('hidden');
        okBtn.disabled = false;
      }

      if (opts.cancelText) {
        cancelBtn.textContent = opts.cancelText;
        cancelBtn.classList.remove('hidden');
      } else {
        cancelBtn.classList.add('hidden');
      }

      okBtn.textContent = opts.confirmText || 'Aceptar';
      okBtn.className = `btn ${opts.danger ? 'btn-danger' : 'btn-primary'}`;

      const finish = (val) => {
        if (!activeDialogResolve) return;
        activeDialogResolve = null;
        backdrop.classList.add('hidden');
        navReconcile();
        resolve(val);
      };

      activeDialogResolve = finish;
      wordEl.oninput = () => {
        okBtn.disabled = Boolean(reqWord && normWord(wordEl.value) !== normWord(reqWord));
      };
      wordEl.onkeydown = (e) => {
        if (e.key === 'Enter' && !okBtn.disabled) {
          e.preventDefault();
          finish(true);
        }
      };
      okBtn.onclick = () => !okBtn.disabled && finish(true);
      cancelBtn.onclick = () => finish(false);
      backdrop.onclick = (e) => {
        if (e.target === backdrop) finish(false);
      };

      backdrop.classList.remove('hidden');
      navReconcile();
      setTimeout(() => {
        if (reqWord) wordEl.focus();
        else if (opts.danger && opts.cancelText) cancelBtn.focus();
        else okBtn.focus();
      }, 30);
    });

  const next = dialogQueue.then(run);
  dialogQueue = next;
  return next;
}

const appAlert = (message, type) => showDialog(message, { type });
const appConfirm = (message, opts = {}) => showDialog(message, { cancelText: 'Cancelar', ...opts });

// ===== HARDWARE BACK BUTTON NAVIGATION STACK =====
let navLayers = [];
let navDepth = 0;
let navBusy = false;
let navDirty = false;
let navTimer = null;

const isVisible = (id) => !$(id)?.classList.contains('hidden');

const LAYER_ORDER = [
  { id: 'feed-view', isOpen: () => state.activeTab === 'feed-view', close: () => switchTab('month-view') },
  { id: 'home-view', isOpen: () => state.activeTab === 'home-view', close: () => switchTab('month-view') },
  { id: 'wish-view', isOpen: () => state.activeTab === 'wish-view', close: () => switchTab('month-view') },
  { id: 'day-overlay', isOpen: () => isVisible('day-overlay'), close: () => closeDayModal() },
  { id: 'reminders-overlay', isOpen: () => isVisible('reminders-overlay'), close: () => closeRemindersModal() },
  { id: 'settings-overlay', isOpen: () => isVisible('settings-overlay'), close: () => closeSettingsModal() },
  { id: 'event-overlay', isOpen: () => isVisible('event-overlay'), close: () => closeEventModal() },
  { id: 'photo-sheet', isOpen: () => isVisible('photo-sheet'), close: () => closePhotoSheet() },
  { id: 'share-mode-sheet', isOpen: () => isVisible('share-mode-sheet'), close: () => closeShareModeSheet() },
  { id: 'type-sheet', isOpen: () => isVisible('type-sheet'), close: () => closeTypeSheet() },
  { id: 'type-create-sheet', isOpen: () => isVisible('type-create-sheet'), close: () => closeTypeCreateSheet() },
  { id: 'lightbox', isOpen: () => isVisible('lightbox'), close: () => closeLightbox() },
  { id: 'app-dialog', isOpen: () => isVisible('app-dialog'), close: () => activeDialogResolve && activeDialogResolve(false) },
];

function navWaitForPop() {
  navBusy = true;
  clearTimeout(navTimer);
  navTimer = setTimeout(() => {
    if (navBusy) {
      navBusy = false;
      navReconcile();
    }
  }, 700);
}

function navSync() {
  if (navBusy) {
    navDirty = true;
    return;
  }
  const want = navLayers.length;
  if (want > navDepth) {
    for (let d = navDepth + 1; d <= want; d++) {
      history.pushState({ navDepth: d }, '');
    }
    navDepth = want;
  } else if (want < navDepth) {
    const delta = navDepth - want;
    navDepth = want;
    navWaitForPop();
    history.go(-delta);
  }
}

function navReconcile() {
  navLayers = navLayers.filter((id) => LAYER_ORDER.find((l) => l.id === id)?.isOpen());
  LAYER_ORDER.forEach((l) => {
    if (l.isOpen() && !navLayers.includes(l.id)) navLayers.push(l.id);
  });
  navSync();
}

window.addEventListener('popstate', (e) => {
  const depth = (e.state && e.state.navDepth) || 0;
  if (navBusy) {
    navBusy = false;
    clearTimeout(navTimer);
    navDepth = depth;
    if (navDirty) {
      navDirty = false;
      navReconcile();
    }
    return;
  }
  navDepth = depth;
  while (navLayers.length > depth) {
    const id = navLayers.pop();
    LAYER_ORDER.find((l) => l.id === id)?.close();
  }
  navReconcile();
});

if (history.state && history.state.navDepth) {
  navDepth = history.state.navDepth;
  navWaitForPop();
  history.go(-navDepth);
}

// ===== PROFILE & ACCENT HELPERS =====
function getMyProfile() {
  return state.usersData[state.currentUID];
}

function getOtherProfile() {
  const otherUID = Object.keys(state.usersData).find((uid) => uid !== state.currentUID);
  return otherUID ? state.usersData[otherUID] : undefined;
}

function myDisplayName() {
  return (
    getMyProfile()?.displayName ||
    LS.get(displayNameKey(state.currentUID)) ||
    (state.user?.email || 'Tú').split('@')[0]
  );
}

function otherDisplayName() {
  return getOtherProfile()?.displayName || 'Tu pareja';
}

function nameOf(uid) {
  return uid === state.currentUID
    ? getMyProfile()?.displayName || 'Tú'
    : state.usersData[uid]?.displayName || 'Tu pareja';
}

function syncAccentsAndHeader() {
  const myAccent = getMyProfile()?.accentColor || LS.get(accentColorKey(state.currentUID)) || DEFAULT_ME;
  const otherAccent = getOtherProfile()?.accentColor || DEFAULT_OTHER;
  document.documentElement.style.setProperty('--accent-me', myAccent);
  document.documentElement.style.setProperty('--accent-other', otherAccent);

  const myName = myDisplayName();
  const otherName = otherDisplayName();
  $('header-name').textContent = myName;
  $('legend-me').textContent = `${myName} (yo)`;
  $('legend-other').textContent = otherName;

  const avatarBtn = $('avatar-btn');
  const photo = getMyProfile()?.photo;
  if (photo) {
    avatarBtn.style.backgroundImage = `url("${photo}")`;
    avatarBtn.textContent = '';
  } else {
    avatarBtn.style.backgroundImage =
      'linear-gradient(135deg, var(--accent-me) 0%, color-mix(in srgb, var(--accent-me) 65%, #fff) 100%)';
    avatarBtn.textContent = (state.user?.email?.[0] || '?').toUpperCase();
  }
}

// ===== THUMBNAIL DOM HELPER =====
const thumbObserver =
  'IntersectionObserver' in window
    ? new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const el = entry.target;
            thumbObserver.unobserve(el);
            const loader = el._loadThumb;
            if (loader) loader();
          });
        },
        { rootMargin: '360px' }
      )
    : null;

function createMediaThumbEl(media, variant, onClick) {
  const isImage = isImageMedia(media);
  const btn = document.createElement('button');
  btn.type = 'button';

  if (isImage) {
    btn.setAttribute('aria-label', 'Abrir foto');
    btn.className =
      variant === 'feed'
        ? 'polaroid-photo media-thumb-feed'
        : variant === 'carousel'
          ? 'polaroid-photo media-thumb-carousel'
          : variant === 'grid'
            ? 'media-thumb-grid'
            : 'media-thumb-square';

    const skel = document.createElement('div');
    skel.className = 'media-thumb-skel';
    btn.appendChild(skel);

    const applyUrl = (url) => {
      if (!url) return;
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.decoding = 'async';
      img.className = 'media-thumb-img';
      img.onerror = () => img.replaceWith(skel);
      skel.replaceWith(img);
    };

    const cached = peekThumb(media);
    if (cached) applyUrl(cached);
    else {
      btn._loadThumb = () => thumbFor(media).then((u) => u && applyUrl(u));
      if (thumbObserver) thumbObserver.observe(btn);
      else btn._loadThumb();
    }
  } else {
    btn.setAttribute('aria-label', 'Reproducir video');
    btn.className =
      variant === 'feed'
        ? 'video-thumb video-thumb-feed'
        : variant === 'carousel'
          ? 'video-thumb video-thumb-carousel'
          : variant === 'grid'
            ? 'media-thumb-grid video-thumb'
            : 'media-thumb-square video-thumb';

    const applyVideoPoster = (url) => {
      if (!url) return;
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.decoding = 'async';
      img.onerror = () => img.remove();
      btn.insertBefore(img, btn.firstChild);
    };

    const cached = peekThumb(media);
    if (cached) applyVideoPoster(cached);
    else {
      btn._loadThumb = () => thumbFor(media).then((u) => u && applyVideoPoster(u));
      if (thumbObserver) thumbObserver.observe(btn);
      else btn._loadThumb();
    }

    const playBadge = document.createElement('span');
    playBadge.className = 'video-play-badge';
    playBadge.innerHTML = svgIcon('play', 16, '#ffffff');
    const tag = document.createElement('span');
    tag.className = 'video-tag';
    tag.textContent = 'VIDEO';
    btn.append(playBadge, tag);
  }

  if (onClick) btn.addEventListener('click', onClick);
  return btn;
}

// ===== EVENT CARD DOM BUILDER =====
function isNewEvent(ev) {
  return !ev.virtual && ev.authorUID !== state.currentUID && !state.seenIds.has(ev.id) && createdMs(ev) > state.seenSince;
}

function buildEventCard(ev, feedStyle = false, observeFn = null) {
  const typesList = allTypes(state.usersData);
  const mine = ev.authorUID === state.currentUID;
  const accent = mine ? 'var(--accent-me)' : 'var(--accent-other)';

  if (ev.virtual) {
    const ts = sortedTypes(ev.types || [ev.type], typesList);
    const rl =
      ts.length > 1
        ? ts.map((t) => `${t.name}: ${repeatLabel(t.repeat).toLowerCase()}`).join(' · ')
        : repeatLabel(ts[0]?.repeat);

    const art = document.createElement('article');
    art.className = 'event-card';
    art.style.borderColor = `color-mix(in srgb, ${accent} 28%, var(--border))`;
    art.style.background = `color-mix(in srgb, ${accent} 6%, var(--surface-2))`;
    art.innerHTML = `
      <div class="event-card-body">
        <h3 class="event-card-title" style="color:${accent}">
          <span class="dot" style="background:${accent};opacity:0.6"></span>
          ${appIcon(ts[0]?.ic || 'repeat', 17)}
          <span>${escapeHTML(ts[0]?.name)}</span>
        </h3>
        <div class="event-card-time">${svgIcon('repeat', 13)}<span>${escapeHTML(rl)}</span></div>
        <p class="event-card-notes">Repetición automática. Edítala para ponerle nombre, notas o fotos solo a este día.</p>
        <div class="event-card-foot">
          <span class="event-card-author">Automático</span>
          <button type="button" class="btn-small">Editar esta repetición</button>
        </div>
      </div>`;
    art.querySelector('button').addEventListener('click', () => openEventModal({ mode: 'virtual', virtualEvent: ev }));
    return art;
  }

  const fresh = isNewEvent(ev);
  const authorName = mine ? `${myDisplayName()} (yo)` : state.usersData[ev.authorUID]?.displayName || 'Tu pareja';
  const iconKey =
    evIconKey(ev) ||
    typesOf(ev)
      .map((id) => typesList.find((t) => t.id === id))
      .find((t) => t && t.id !== 'event' && t.ic)?.ic ||
    primaryType(ev, typesList).ic ||
    'calendar';

  const art = document.createElement('article');
  art.className = 'event-card';
  art.dataset.eventId = ev.id;
  art.style.borderColor = fresh ? 'var(--accent-other)' : `color-mix(in srgb, ${accent} 28%, var(--border))`;
  art.style.background = `color-mix(in srgb, ${accent} 6%, var(--surface-2))`;
  if (fresh) {
    art.style.boxShadow =
      '0 0 0 1px var(--accent-other), 0 8px 24px color-mix(in srgb, var(--accent-other) 16%, transparent)';
  }

  if (feedStyle) {
    const dt = new Date(`${ev.date}T00:00:00`).toLocaleDateString('es-419', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const head = document.createElement('div');
    head.className = 'event-card-head';
    head.innerHTML = `
      <span class="dot" style="background:${accent};margin-top:8px"></span>
      <div style="flex:1;min-width:0">
        <h3 class="event-card-title event-card-feed-title" style="color:${accent}">
          ${appIcon(iconKey, 18)}
          <span>${escapeHTML(ev.title)}</span>
          ${fresh ? '<span class="new-pill">· Nuevo</span>' : ''}
        </h3>
        <div class="event-card-date">${escapeHTML(dt)}</div>
      </div>`;
    art.appendChild(head);
  }

  if (ev.images && ev.images.length) {
    const strip = document.createElement('div');
    strip.className = 'media-strip';
    ev.images.forEach((m, idx) => {
      strip.appendChild(
        createMediaThumbEl(m, feedStyle ? 'feed' : 'carousel', () => openLightbox(ev.images, idx))
      );
    });
    art.appendChild(strip);
  }

  const body = document.createElement('div');
  body.className = 'event-card-body';

  if (!feedStyle) {
    const h3 = document.createElement('h3');
    h3.className = 'event-card-title';
    h3.style.color = accent;
    h3.innerHTML = `<span class="dot" style="width:8px;height:8px;background:${accent}"></span>${appIcon(
      iconKey,
      17
    )}<span>${escapeHTML(ev.title)}</span>${fresh ? '<span class="new-pill">· Nuevo</span>' : ''}`;
    body.appendChild(h3);
  }

  if (ev.time) {
    const tm = document.createElement('div');
    tm.className = 'event-card-time tabular-nums';
    tm.innerHTML = `${svgIcon('clock', 13)}<span>${escapeHTML(ev.time)}</span>`;
    body.appendChild(tm);
  }

  if (ev.notes) {
    const p = document.createElement('p');
    p.className = 'event-card-notes';
    p.textContent = ev.notes;
    body.appendChild(p);
  }

  const foot = document.createElement('div');
  foot.className = 'event-card-foot';
  const authSpan = document.createElement('span');
  authSpan.className = 'event-card-author';
  authSpan.textContent = authorName;

  const acts = document.createElement('div');
  acts.className = 'event-card-actions';

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'btn-small';
  shareBtn.innerHTML = `${svgIcon('share2', 14)}<span>Compartir</span>`;
  shareBtn.addEventListener('click', () => handleShareEvent(ev));

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'btn-small';
  editBtn.innerHTML = `${svgIcon('pencil', 14)}<span>Editar</span>`;
  editBtn.addEventListener('click', () => openEventModal({ mode: 'edit', event: ev }));

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn-small danger-hover';
  delBtn.setAttribute('aria-label', 'Eliminar evento');
  delBtn.innerHTML = svgIcon('trash2', 14);
  delBtn.addEventListener('click', () => void handleDeleteEvent(ev));

  acts.append(shareBtn, editBtn, delBtn);
  foot.append(authSpan, acts);
  body.appendChild(foot);
  art.appendChild(body);

  if (fresh && observeFn) observeFn(art);
  return art;
}

// ===== CALENDAR RENDERING =====
function renderCalendar() {
  if (!state.currentUID || state.bioLocked) return;

  const year = state.currentDate.getFullYear();
  const month = state.currentDate.getMonth();
  const nowD = new Date();
  const isCurrentMonth = year === nowD.getFullYear() && month === nowD.getMonth();
  const todayStr = dateKey(nowD);

  $('month-title').textContent = state.currentDate.toLocaleDateString('es-419', {
    month: 'long',
    year: 'numeric',
  });
  $('today-btn').classList.toggle('hidden', isCurrentMonth);

  const wrap = $('calendar-wrap');
  wrap.classList.remove('cal-slide-left', 'cal-slide-right');
  if (state.slideAnim === 'right') {
    void wrap.offsetWidth;
    wrap.classList.add('cal-slide-right');
    state.slideAnim = null;
  } else if (state.slideAnim === 'left') {
    void wrap.offsetWidth;
    wrap.classList.add('cal-slide-left');
    state.slideAnim = null;
  }

  const grid = $('calendar-grid');
  grid.innerHTML = '';

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const typesList = allTypes(state.usersData);
  const frag = document.createDocumentFragment();

  for (let i = 0; i < 42; i++) {
    const dayNum = i - firstDay + 1;
    const isOther = dayNum <= 0 || dayNum > daysInMonth;

    if (isOther) {
      const empty = document.createElement('div');
      empty.className = 'day-cell other-month';
      frag.appendChild(empty);
      continue;
    }

    if (!state.eventsReady) {
      const skel = document.createElement('div');
      skel.className = 'day-cell skeleton';
      frag.appendChild(skel);
      continue;
    }

    const cellDate = new Date(year, month, dayNum);
    const key = dateKey(cellDate);
    const isToday = key === todayStr;
    const dayEvents = eventsOnDay(key, state.eventsCache, typesList);
    const hasNew = dayEvents.some(isNewEvent);
    const thumbEvent = dayEvents.find((ev) => ev.images && ev.images.some(isImageMedia));
    const thumbMedia = thumbEvent?.images?.find(isImageMedia);
    const hasPhoto = Boolean(thumbMedia);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `day-cell${hasPhoto ? ' has-photo' : ''}${isToday ? ' today' : ''}`;
    btn.setAttribute(
      'aria-label',
      `${dayNum} de ${state.currentDate.toLocaleDateString('es-419', { month: 'long' })}${
        dayEvents.length ? `, ${dayEvents.length} evento(s)` : ''
      }${hasNew ? ', con novedades' : ''}`
    );

    if (thumbMedia) {
      const bg = document.createElement('div');
      bg.className = 'day-photo-bg';
      const cached = peekThumb(thumbMedia);
      if (cached) bg.style.backgroundImage = `url("${cached}")`;
      else {
        thumbFor(thumbMedia, true).then((url) => {
          if (url) bg.style.backgroundImage = `url("${url}")`;
        });
      }
      btn.appendChild(bg);
    }

    const numEl = document.createElement('span');
    numEl.className = 'day-num tabular-nums';
    numEl.textContent = String(dayNum);
    btn.appendChild(numEl);

    if (hasNew) {
      const nd = document.createElement('span');
      nd.className = 'day-new-dot';
      nd.setAttribute('aria-hidden', 'true');
      btn.appendChild(nd);
    }

    const dots = document.createElement('div');
    dots.className = 'day-dots';
    dayEvents.slice(0, 4).forEach((ev) => {
      const d = document.createElement('span');
      d.className = 'ev-dot';
      d.style.backgroundColor = ev.authorUID === state.currentUID ? 'var(--accent-me)' : 'var(--accent-other)';
      if (ev.virtual) d.style.opacity = '0.5';
      dots.appendChild(d);
    });
    btn.appendChild(dots);

    btn.addEventListener('click', () => {
      if (dayEvents.length > 0) openDayModal(key, cellDate);
      else openEventModal({ mode: 'new', date: key });
    });

    frag.appendChild(btn);
  }

  grid.appendChild(frag);
}

// ===== FEED ("RECUERDOS") RENDERING =====
let feedSeenObserver = null;
if ('IntersectionObserver' in window) {
  feedSeenObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const id = entry.target.dataset.eventId;
        if (entry.isIntersecting && id) state.feedSeenCandidates.add(id);
      });
    },
    { threshold: 0.5 }
  );
}

function renderFeed() {
  if (!state.currentUID || state.activeTab !== 'feed-view') return;
  const container = $('feed-content');
  container.innerHTML = '';

  if (!state.eventsReady) {
    container.innerHTML =
      '<div class="feed-grid"><div class="card skeleton" style="height:240px"></div><div class="card skeleton" style="height:240px"></div></div>';
    return;
  }

  const q = state.feedQuery.trim().toLowerCase();
  const filtered = state.eventsCache
    .filter((ev) => ev.images && ev.images.length > 0)
    .filter((ev) => {
      if (state.feedAuthor === 'me' && ev.authorUID !== state.currentUID) return false;
      if (state.feedAuthor === 'other' && ev.authorUID === state.currentUID) return false;
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        (ev.notes || '').toLowerCase().includes(q) ||
        ev.date.includes(q)
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'feed-empty';
    empty.innerHTML =
      q || state.feedAuthor !== 'all'
        ? 'No encontramos recuerdos con ese filtro.<span>Prueba limpiando la búsqueda.</span>'
        : 'Aún no hay recuerdos con fotos o videos.<span>Agrega uno tocando cualquier día en el calendario.</span>';
    container.appendChild(empty);
    return;
  }

  const visible = filtered.slice(0, state.feedLimit);
  const sections = [];
  visible.forEach((ev) => {
    const k = state.feedGroupBy === 'year' ? ev.date.slice(0, 4) : ev.date.slice(0, 7);
    const [y, m] = ev.date.split('-').map(Number);
    const title =
      state.feedGroupBy === 'year'
        ? String(y)
        : new Date(y, m - 1, 1).toLocaleDateString('es-419', { month: 'long', year: 'numeric' });
    const last = sections[sections.length - 1];
    if (!last || last.key !== k) sections.push({ key: k, title, items: [ev] });
    else last.items.push(ev);
  });

  const stack = document.createElement('div');
  stack.className = 'stack-4';
  sections.forEach((sec) => {
    const wrap = document.createElement('div');
    const h = document.createElement('h3');
    h.className = 'feed-group-title';
    h.textContent = sec.title;
    const grid = document.createElement('div');
    grid.className = 'feed-grid';
    sec.items.forEach((ev) => {
      grid.appendChild(
        buildEventCard(ev, true, (node) => {
          if (feedSeenObserver) feedSeenObserver.observe(node);
        })
      );
    });
    wrap.append(h, grid);
    stack.appendChild(wrap);
  });

  if (state.feedLimit < filtered.length) {
    const sentinel = document.createElement('div');
    sentinel.style.height = '8px';
    stack.appendChild(sentinel);
    if ('IntersectionObserver' in window) {
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            obs.disconnect();
            state.feedLimit = Math.min(filtered.length, state.feedLimit + 12);
            renderFeed();
          }
        },
        { rootMargin: '600px' }
      );
      obs.observe(sentinel);
    } else {
      state.feedLimit = filtered.length;
    }
  }

  container.appendChild(stack);
}

// ===== HOME ("JUNTOS") RENDERING =====
function joinEs(p) {
  return p.length < 2 ? p[0] || '' : `${p.slice(0, -1).join(', ')} y ${p[p.length - 1]}`;
}

function fmtMsgTime(ts) {
  const d = new Date(ts || Date.now());
  const hm = d.toLocaleTimeString('es-419', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? hm
    : `${d.toLocaleDateString('es-419', { day: 'numeric', month: 'short' })} ${hm}`;
}

function getSinceDate() {
  let best = null;
  Object.values(state.usersData).forEach((u) => {
    if (u?.since && (!best || (u.sinceAt || 0) > (best.sinceAt || 0))) best = u;
  });
  return best ? best.since || null : null;
}

function getMessages() {
  return state.socialDocs
    .filter((d) => d.kind === 'msg')
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

function getWishes() {
  return state.socialDocs.filter((d) => d.kind === 'wish');
}

function renderHome() {
  if (!state.currentUID || state.activeTab !== 'home-view') return;
  const sinceDate = getSinceDate();
  const t0 = todayDate();
  const typesList = allTypes(state.usersData);

  // Days together card
  const daysCard = $('days-card');
  if (!sinceDate || state.editingSince) {
    daysCard.className = 'card';
    daysCard.innerHTML = `
      <div class="stack-3">
        <h3 class="card-title"><span style="color:var(--accent-other)">${svgIcon('heart', 18)}</span><span>Días juntos</span></h3>
        <p style="font-size:0.875rem;color:var(--text-dim)">¿Desde cuándo están juntos? Ambos verán el contador compartido.</p>
        <input id="since-input" type="date" max="${dateKey(new Date())}" value="${escapeHTML(sinceDate || '')}" class="field-input field-input-sm" />
        <div style="display:flex;gap:8px">
          ${sinceDate ? '<button id="since-cancel" type="button" class="btn btn-outline" style="flex:1;min-height:44px">Cancelar</button>' : ''}
          <button id="since-save" type="button" class="btn btn-primary" style="flex:1;min-height:44px">Guardar fecha</button>
        </div>
      </div>`;
    daysCard.querySelector('#since-cancel')?.addEventListener('click', () => {
      state.editingSince = false;
      renderHome();
    });
    daysCard.querySelector('#since-save').addEventListener('click', async () => {
      const val = daysCard.querySelector('#since-input').value;
      if (!val) return;
      await commitWrite(
        setDoc(
          doc(db, 'users', state.currentUID),
          { since: val, sinceAt: Date.now(), updatedAt: serverTimestamp() },
          { merge: true }
        ),
        (msg) => void appAlert(msg, 'error')
      );
      state.editingSince = false;
      renderHome();
    });
  } else {
    const s = keyDate(sinceDate);
    const days = daysBetween(s, t0);
    const num = Math.abs(days);
    let sub = '';
    let next = '';
    let pct = 0;

    if (days >= 0) {
      let y = t0.getFullYear() - s.getFullYear();
      let m = t0.getMonth() - s.getMonth();
      let d = t0.getDate() - s.getDate();
      if (d < 0) {
        m--;
        d += new Date(t0.getFullYear(), t0.getMonth(), 0).getDate();
      }
      if (m < 0) {
        y--;
        m += 12;
      }
      const parts = [];
      if (y) parts.push(`${y} ${y === 1 ? 'año' : 'años'}`);
      if (m) parts.push(`${m} ${m === 1 ? 'mes' : 'meses'}`);
      if (d) parts.push(`${d} ${d === 1 ? 'día' : 'días'}`);
      sub = joinEs(parts);

      const ms = milestonesFor(s);
      const nx = ms.find((x) => x.n >= days);
      const pv = [...ms].reverse().find((x) => x.n < days);
      const pn = pv ? pv.n : 0;
      if (nx) {
        if (nx.n === days) {
          next = `¡Hoy cumplen ${nx.label}!`;
          pct = 100;
        } else {
          pct = Math.round(((days - pn) / Math.max(1, nx.n - pn)) * 100);
          const targetDate = new Date(s.getFullYear(), s.getMonth(), s.getDate() + nx.n);
          next = `Próximo hito: ${nx.label} · ${fmtDate(targetDate)} · faltan ${nx.n - days} días`;
        }
      }
    }

    daysCard.className = 'card days-together-gradient';
    daysCard.innerHTML = `
      <div style="text-align:center">
        <div class="micro-heading" style="margin-bottom:0">${days >= 0 ? 'Llevamos juntos' : 'Faltan para empezar'}</div>
        <div class="font-display days-number tabular-nums">${num}</div>
        <div style="font-size:0.875rem;color:var(--text-dim);margin-top:4px">${num === 1 ? 'día' : 'días'}</div>
        ${sub ? `<div style="font-size:0.875rem;margin-top:8px">${escapeHTML(sub)}</div>` : ''}
        ${
          days >= 0
            ? `<div class="progress-track mt-4" style="margin-bottom:8px">
                 <div class="progress-fill" style="width:${pct}%;background:linear-gradient(90deg,var(--accent-me),var(--accent-other))"></div>
               </div>
               <p style="font-size:12px;color:var(--text-dim)">${escapeHTML(next)}</p>`
            : ''
        }
        <button id="since-edit" type="button" class="btn-small mt-4" style="min-height:44px;padding:0 16px">Cambiar fecha</button>
      </div>`;
    daysCard.querySelector('#since-edit').addEventListener('click', () => {
      state.editingSince = true;
      renderHome();
    });
  }

  // Countdowns card
  const cdCard = $('countdowns-card');
  const cdItems = [];
  let hasFlag = false;
  state.eventsCache.forEach((ev) => {
    if (!ev.countdown || !ev.date) return;
    hasFlag = true;
    const d = nextOccurrence(ev, t0, typesList);
    if (d) {
      cdItems.push({
        title: ev.title,
        icon: evIconKey(ev) || primaryType(ev, typesList).ic || 'calendar',
        date: d,
        diff: daysBetween(t0, d),
        key: dateKey(d),
      });
    }
  });
  if (sinceDate) {
    const s = keyDate(sinceDate);
    const days = daysBetween(s, t0);
    if (days >= 0) {
      const nx = milestonesFor(s).find((x) => x.n >= days);
      if (nx) {
        cdItems.push({
          title: nx.label,
          icon: nx.icon,
          date: new Date(s.getFullYear(), s.getMonth(), s.getDate() + nx.n),
          diff: nx.n - days,
          milestone: true,
        });
      }
    }
  }
  cdItems.sort((a, b) => a.diff - b.diff);

  cdCard.innerHTML = `<h3 class="card-title mb-4"><span style="color:#D29922">${svgIcon('hourglass', 18)}</span><span>Cuenta regresiva</span></h3>`;
  const cdList = document.createElement('div');
  cdItems.slice(0, 6).forEach((it) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'countdown-row';
    row.disabled = Boolean(it.milestone);
    row.innerHTML = `
      ${appIcon(it.icon, 22)}
      <div style="flex:1;min-width:0">
        <div style="font-weight:600;font-size:0.875rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHTML(it.title)}</div>
        <div style="font-size:12px;color:var(--text-muted);text-transform:capitalize">${escapeHTML(
          fmtDate(it.date, { weekday: 'long', day: 'numeric', month: 'long' })
        )}</div>
      </div>
      <div class="tabular-nums" style="text-align:center;min-width:54px;flex-shrink:0">
        ${
          it.diff === 0
            ? '<span class="font-display" style="font-size:1.1rem;font-weight:700;color:var(--accent-me)">¡Hoy!</span>'
            : `<span class="font-display" style="display:block;font-size:1.25rem;font-weight:700;color:var(--accent-me);line-height:1">${it.diff}</span>
               <span style="font-size:10px;text-transform:uppercase;color:var(--text-muted)">${it.diff === 1 ? 'día' : 'días'}</span>`
        }
      </div>`;
    if (!it.milestone && it.key) {
      row.addEventListener('click', () => openDayModal(it.key, it.date));
    }
    cdList.appendChild(row);
  });
  cdCard.appendChild(cdList);
  if (!hasFlag) {
    const p = document.createElement('p');
    p.style.cssText = 'font-size:12px;color:var(--text-muted);padding-top:8px';
    p.textContent = 'Marca un evento con «Cuenta regresiva» al crearlo o editarlo y aparecerá aquí.';
    cdCard.appendChild(p);
  }

  // Messages card
  const msgCard = $('messages-card');
  const perm = 'Notification' in window ? Notification.permission : 'denied';
  const permLabel = perm === 'granted' ? 'Avisos activos' : perm === 'denied' ? 'Avisos bloqueados' : 'Activar avisos';

  msgCard.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px">
      <h3 class="card-title"><span style="color:#56B6C2">${svgIcon('chat', 18)}</span><span>Mensajes</span></h3>
      ${
        'Notification' in window
          ? `<button id="notif-perm-btn" type="button" class="btn-small" ${perm !== 'default' ? 'disabled style="opacity:0.6"' : ''}>
               ${svgIcon('bell', 14)}<span>${permLabel}</span>
             </button>`
          : ''
      }
    </div>
    <div id="quick-msgs" class="quick-msgs"></div>
    <div class="msg-compose">
      <input id="msg-input" type="text" maxlength="240" placeholder="Escribe algo lindo…" aria-label="Escribir mensaje" class="field-input field-input-sm" style="flex:1;min-width:0" />
      <button id="msg-send-btn" type="button" class="btn btn-primary" style="min-height:46px;padding:0 16px">
        ${svgIcon('send', 15)}<span>Enviar</span>
      </button>
    </div>
    <div id="msg-list" class="msg-list"></div>`;

  msgCard.querySelector('#notif-perm-btn')?.addEventListener('click', () => {
    Notification.requestPermission().then(() => renderHome(), () => {});
  });

  const qWrap = msgCard.querySelector('#quick-msgs');
  MSG_QUICK.forEach((txt) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = txt;
    b.addEventListener('click', () => void sendSocialMessage(txt));
    qWrap.appendChild(b);
  });

  const msgInp = msgCard.querySelector('#msg-input');
  const sendNow = () => {
    const clean = msgInp.value.trim();
    if (!clean) return;
    msgInp.value = '';
    void sendSocialMessage(clean);
  };
  msgCard.querySelector('#msg-send-btn').addEventListener('click', sendNow);
  msgInp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendNow();
    }
  });

  const listEl = msgCard.querySelector('#msg-list');
  const recent = getMessages().slice(-30).reverse();
  if (!recent.length) {
    listEl.innerHTML =
      '<p style="text-align:center;font-size:0.875rem;color:var(--text-muted);padding:24px 0">Aún no hay mensajes.<br>Envía el primero.</p>';
  } else {
    recent.forEach((m) => {
      const mine = m.authorUID === state.currentUID;
      const b = document.createElement('button');
      b.type = 'button';
      b.disabled = !mine;
      b.className = `msg-bubble ${mine ? 'mine' : 'other'}`;
      if (mine) b.title = 'Toca para eliminar este mensaje';
      b.innerHTML = `
        <p style="font-size:0.875rem;word-break:break-word">${escapeHTML(m.text)}</p>
        <div class="msg-meta tabular-nums">${!mine ? `${escapeHTML(nameOf(m.authorUID))} · ` : ''}${escapeHTML(
        fmtMsgTime(m.ts)
      )}</div>`;
      if (mine) {
        b.addEventListener('click', async () => {
          if (await appConfirm('¿Eliminar este mensaje?', { confirmText: 'Eliminar', danger: true })) {
            await commitWrite(deleteDoc(doc(db, 'events', m.id)), (msg) => void appAlert(msg, 'error'));
          }
        });
      }
      listEl.appendChild(b);
    });
  }
}

async function sendSocialMessage(text) {
  const id = `msg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await commitWrite(
    setDoc(doc(db, 'events', id), {
      kind: 'msg',
      text: text.slice(0, 240),
      authorUID: state.currentUID,
      ts: Date.now(),
    }),
    (msg) => void appAlert(msg, 'error')
  );
}

// ===== WISHLIST ("DESEOS") RENDERING =====
function paintWishCats() {
  const wrap = $('wish-cats');
  wrap.innerHTML = '';
  Object.keys(WISH_CATS).forEach((k) => {
    const c = WISH_CATS[k];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `chip${state.wishCat === k ? ' sel' : ''}`;
    b.innerHTML = `${appIcon(c.icon, 15)}<span>${escapeHTML(c.label)}</span>`;
    b.addEventListener('click', () => {
      state.wishCat = k;
      paintWishCats();
    });
    wrap.appendChild(b);
  });
}

function renderWish() {
  if (!state.currentUID || state.activeTab !== 'wish-view') return;
  paintWishCats();
  const listEl = $('wish-list');
  listEl.innerHTML = '';
  const all = getWishes();
  if (!all.length) {
    listEl.innerHTML =
      '<div class="feed-empty">Su lista está vacía<span>Agreguen lugares, películas o viajes que quieran compartir.</span></div>';
    return;
  }

  const buildRow = (w) => {
    const c = WISH_CATS[w.cat] || WISH_CATS.other;
    const ev = w.eventId ? state.eventsMap.get(w.eventId) : null;
    const mine = w.authorUID === state.currentUID;
    const accent = mine ? 'var(--accent-me)' : 'var(--accent-other)';

    const row = document.createElement('div');
    row.className = `wish-item${w.done ? ' done' : ''}`;
    row.style.borderColor = `color-mix(in srgb, ${accent} 25%, var(--border))`;
    row.style.background = `color-mix(in srgb, ${accent} 5%, var(--surface-2))`;
    row.innerHTML = `
      <div class="wish-item-ico">${appIcon(c.icon, 20)}</div>
      <div class="wish-item-body">
        <div class="wish-item-title">${escapeHTML(w.title)}</div>
        <div class="wish-item-sub">${escapeHTML(c.label)} · ${escapeHTML(nameOf(w.authorUID))}${
      w.done && w.doneAt
        ? ` · hecho el ${escapeHTML(fmtDate(new Date(w.doneAt), { day: 'numeric', month: 'short', year: 'numeric' }))}`
        : ''
    }</div>
      </div>
      <div class="wish-item-acts"></div>`;

    const acts = row.querySelector('.wish-item-acts');
    if (!w.done) {
      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'btn-small primary';
      doneBtn.innerHTML = `${svgIcon('check', 14)}<span>Hecho</span>`;
      doneBtn.addEventListener('click', () => {
        openEventModal({
          mode: 'new',
          date: dateKey(new Date()),
          title: w.title,
          icon: c.icon,
          wishId: w.id,
        });
        showToast('Agrega las fotos y guarda para pasarlo a Recuerdos', 4000);
      });
      acts.appendChild(doneBtn);
    } else {
      if (ev) {
        const viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.className = 'btn-small';
        viewBtn.textContent = 'Ver recuerdo';
        viewBtn.addEventListener('click', () => openDayModal(ev.date, keyDate(ev.date)));
        acts.appendChild(viewBtn);
      }
      const undoBtn = document.createElement('button');
      undoBtn.type = 'button';
      undoBtn.className = 'btn-small';
      undoBtn.innerHTML = `${svgIcon('rotateCcw', 13)}<span>Deshacer</span>`;
      undoBtn.addEventListener(
        'click',
        () =>
          void commitWrite(
            updateDoc(doc(db, 'events', w.id), { done: false, doneAt: null, eventId: null }),
            (msg) => void appAlert(msg, 'error')
          )
      );
      acts.appendChild(undoBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-small danger-hover';
    delBtn.setAttribute('aria-label', `Quitar ${w.title}`);
    delBtn.innerHTML = svgIcon('trash2', 14);
    delBtn.addEventListener('click', async () => {
      if (await appConfirm(`¿Quitar «${w.title}» de la lista?`, { confirmText: 'Quitar', danger: true })) {
        await commitWrite(deleteDoc(doc(db, 'events', w.id)), (msg) => void appAlert(msg, 'error'));
      }
    });
    acts.appendChild(delBtn);
    return row;
  };

  const pending = all.filter((w) => !w.done).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const done = all.filter((w) => w.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

  [
    ['Pendientes', pending],
    ['Hechos', done],
  ].forEach(([title, arr]) => {
    if (!arr.length) return;
    const sec = document.createElement('div');
    sec.className = 'stack-2';
    const h = document.createElement('h3');
    h.className = 'feed-group-title tabular-nums';
    h.style.marginBottom = '4px';
    h.textContent = `${title} (${arr.length})`;
    sec.appendChild(h);
    arr.forEach((w) => sec.appendChild(buildRow(w)));
    listEl.appendChild(sec);
  });
}

// ===== BADGES & SEEN TRACKING =====
function markSeen(ids) {
  if (!state.currentUID || !ids.length) return;
  let changed = false;
  ids.forEach((id) => {
    if (!state.seenIds.has(id)) {
      state.seenIds.add(id);
      changed = true;
    }
  });
  if (!changed) return;
  let arr = [...state.seenIds];
  if (arr.length > 400 && state.eventsCache.length) {
    const alive = new Set(state.eventsCache.map((e) => e.id));
    arr = arr.filter((id) => alive.has(id));
    state.seenIds = new Set(arr);
  }
  LS.set(seenIdsKey(state.currentUID), JSON.stringify(arr));
  updateBadges();
  renderCalendar();
}

function updateBadges() {
  if (!state.currentUID) return;
  const typesList = allTypes(state.usersData);
  const reminders = computeReminders(state.remCfg, state.eventsCache, typesList);

  const remBadge = $('reminders-badge');
  if (reminders.length > 0) {
    remBadge.textContent = reminders.length > 9 ? '9+' : String(reminders.length);
    remBadge.classList.remove('hidden');
  } else {
    remBadge.classList.add('hidden');
  }

  const newFeed = state.eventsCache.filter(
    (ev) =>
      ev.authorUID !== state.currentUID &&
      !state.seenIds.has(ev.id) &&
      createdMs(ev) > state.seenSince &&
      Boolean(ev.images && ev.images.length)
  ).length;
  const fb = $('feed-badge');
  if (newFeed > 0) {
    fb.textContent = newFeed > 9 ? '9+' : String(newFeed);
    fb.classList.remove('hidden');
  } else {
    fb.classList.add('hidden');
  }

  const lastRead = Number(LS.get(msgReadKey(state.currentUID)) || 0);
  const unreadMsgs = getMessages().filter((m) => m.authorUID !== state.currentUID && (m.ts || 0) > lastRead).length;
  const mb = $('msg-badge');
  if (unreadMsgs > 0) {
    mb.textContent = unreadMsgs > 9 ? '9+' : String(unreadMsgs);
    mb.classList.remove('hidden');
  } else {
    mb.classList.add('hidden');
  }

  try {
    if (unreadMsgs > 0 && navigator.setAppBadge) navigator.setAppBadge(unreadMsgs).catch(() => {});
    else if (unreadMsgs === 0 && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  } catch {
    // Unsupported badge API
  }
}

function markMessagesReadIfVisible() {
  if (!state.currentUID || state.bioLocked || state.activeTab !== 'home-view' || document.hidden) return;
  const lastTs = getMessages()
    .filter((m) => m.authorUID !== state.currentUID)
    .reduce((mx, m) => Math.max(mx, m.ts || 0), 0);
  if (lastTs > Number(LS.get(msgReadKey(state.currentUID)) || 0)) {
    LS.set(msgReadKey(state.currentUID), String(lastTs));
    updateBadges();
  }
}

// ===== TAB NAVIGATION =====
function switchTab(nextTab) {
  if (state.activeTab === 'feed-view' && nextTab !== 'feed-view' && state.feedSeenCandidates.size > 0) {
    markSeen([...state.feedSeenCandidates]);
    state.feedSeenCandidates.clear();
  }

  state.activeTab = nextTab;
  document.querySelectorAll('.tab-view').forEach((sec) => sec.classList.toggle('active', sec.id === nextTab));
  document.querySelectorAll('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === nextTab));

  if (nextTab === 'month-view') renderCalendar();
  else if (nextTab === 'feed-view') renderFeed();
  else if (nextTab === 'home-view') {
    markMessagesReadIfVisible();
    renderHome();
  } else if (nextTab === 'wish-view') renderWish();

  navReconcile();
}

// ===== DAY MODAL =====
function openDayModal(key, dateObj) {
  state.selectedDay = { key, date: dateObj };
  renderDayModal();
  $('day-overlay').classList.remove('hidden');
  navReconcile();
}

function renderDayModal() {
  if (!state.selectedDay) return;
  const { key, date } = state.selectedDay;
  $('day-modal-title').textContent = date.toLocaleDateString('es-419', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const typesList = allTypes(state.usersData);
  const dayEvents = eventsOnDay(key, state.eventsCache, typesList);
  const list = $('day-events-list');
  list.innerHTML = '';

  if (!dayEvents.length) {
    list.innerHTML = '<p style="text-align:center;font-size:0.875rem;color:var(--text-muted);padding:40px 0">Sin eventos en este día</p>';
    return;
  }

  dayEvents.forEach((ev) => {
    if (isNewEvent(ev)) state.daySeenOnOpen.add(ev.id);
    list.appendChild(buildEventCard(ev, false));
  });
}

function closeDayModal() {
  if (!isVisible('day-overlay')) return;
  $('day-overlay').classList.add('hidden');
  state.selectedDay = null;
  if (state.daySeenOnOpen.size > 0) {
    markSeen([...state.daySeenOnOpen]);
    state.daySeenOnOpen.clear();
  }
  navReconcile();
}

// ===== EVENT MODAL & TYPE SHEETS =====
function renderEventModalIcons() {
  const grid = $('ev-icon-grid');
  grid.innerHTML = '';
  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = `ico-choice${state.evDraft.icon === '' ? ' sel' : ''}`;
  autoBtn.textContent = 'Auto';
  autoBtn.addEventListener('click', () => {
    state.evDraft.icon = '';
    renderEventModalIcons();
  });
  grid.appendChild(autoBtn);

  PICK_ICONS.forEach((k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ico-choice${state.evDraft.icon === k ? ' sel' : ''}`;
    b.setAttribute('aria-label', `Elegir icono ${k}`);
    b.innerHTML = appIcon(k, 18);
    b.addEventListener('click', () => {
      state.evDraft.icon = k;
      renderEventModalIcons();
    });
    grid.appendChild(b);
  });
}

function renderEventModalTypes() {
  const typesList = allTypes(state.usersData);
  const chosen = state.evDraft.selectedTypes.map((id) => typeOf(id, typesList));
  $('ev-types-icon').innerHTML = chosen
    .slice(0, 2)
    .map((t) => appIcon(t.ic || 'tag', chosen.length > 1 ? 15 : 20))
    .join('');
  $('ev-types-label').textContent = chosen.map((t) => t.name).join(' + ');

  const hints = chosen
    .filter((t) => Boolean(t.repeat))
    .map((t) => `${chosen.length > 1 ? `${t.name}: ` : ''}${repeatLabel(t.repeat).toLowerCase()}`);

  const hintEl = $('ev-repeat-hint');
  if (hints.length) {
    hintEl.innerHTML = `${svgIcon('repeat', 13)}<span>${escapeHTML(hints.join(' · '))} — cada repetición se edita por separado</span>`;
    hintEl.classList.remove('hidden');
  } else {
    hintEl.classList.add('hidden');
  }
}

function renderEventModalPendingMedia() {
  const wrap = $('ev-pending-media');
  wrap.innerHTML = '';
  state.evDraft.pendingImages.forEach((media, idx) => {
    const cell = document.createElement('div');
    cell.className = 'pending-media-item';
    cell.appendChild(createMediaThumbEl(media, 'thumb'));
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'remove-media-btn';
    rm.setAttribute('aria-label', 'Quitar archivo');
    rm.innerHTML = svgIcon('x', 14);
    rm.addEventListener('click', () => {
      state.evDraft.pendingImages.splice(idx, 1);
      renderEventModalPendingMedia();
    });
    cell.appendChild(rm);
    wrap.appendChild(cell);
  });
}

function openEventModal(init) {
  const typesList = allTypes(state.usersData);
  state.evSaving = false;
  $('save-event-btn').disabled = false;
  $('save-event-btn').textContent = 'Guardar';
  $('cancel-event-btn').disabled = false;
  $('cancel-event-x').disabled = false;
  $('ev-proc-wrap').classList.add('hidden');

  if (init.mode === 'edit' && init.event) {
    const ev = init.event;
    $('event-modal-title').textContent = 'Editar evento';
    state.evDraft = {
      editingId: ev.id,
      origImages: ev.images ? [...ev.images] : [],
      wishId: null,
      selectedTypes: typesOf(ev),
      icon: ev.icon || '',
      pendingImages: ev.images ? [...ev.images] : [],
    };
    $('ev-title').value = ev.title || '';
    $('ev-date').value = ev.date || '';
    $('ev-time').value = ev.time || '';
    $('ev-notes').value = ev.notes || '';
    $('ev-countdown').checked = Boolean(ev.countdown);
  } else if (init.mode === 'virtual' && init.virtualEvent) {
    const vev = init.virtualEvent;
    const pt = typeOf(typesOf(vev)[0], typesList);
    $('event-modal-title').textContent = 'Editar repetición';
    state.evDraft = {
      editingId: null,
      origImages: [],
      wishId: null,
      selectedTypes: typesOf(vev),
      icon: '',
      pendingImages: [],
    };
    $('ev-title').value = pt.name;
    $('ev-date').value = vev.date || '';
    $('ev-time').value = '';
    $('ev-notes').value = '';
    $('ev-countdown').checked = false;
  } else {
    $('event-modal-title').textContent = 'Nuevo evento';
    state.evDraft = {
      editingId: null,
      origImages: [],
      wishId: init.wishId || null,
      selectedTypes: ['event'],
      icon: init.icon || '',
      pendingImages: [],
    };
    $('ev-title').value = init.title || '';
    $('ev-date').value = init.date || '';
    $('ev-time').value = '';
    $('ev-notes').value = '';
    $('ev-countdown').checked = false;
  }

  renderEventModalTypes();
  renderEventModalIcons();
  renderEventModalPendingMedia();
  $('event-overlay').classList.remove('hidden');
  navReconcile();
}

function closeEventModal() {
  if (state.evSaving || !isVisible('event-overlay')) return;
  $('event-overlay').classList.add('hidden');
  state.evDraft = null;
  navReconcile();
}

function openTypeSheet() {
  const typesList = allTypes(state.usersData);
  const list = $('type-sheet-list');
  list.innerHTML = '';

  typesList.forEach((t) => {
    const on = state.evDraft.selectedTypes.includes(t.id);
    const who = t.owner && t.owner !== state.currentUID ? ' · de tu pareja' : '';
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `type-row${on ? ' sel' : ''}`;
    row.innerHTML = `
      <span class="type-row-ico">${appIcon(t.ic || 'tag', 22)}</span>
      <span style="flex:1;min-width:0">
        <div style="font-weight:600;font-size:0.875rem">${escapeHTML(t.name)}</div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:2px">${escapeHTML(repeatLabel(t.repeat))}${escapeHTML(who)}</div>
      </span>
      <span class="type-row-check">${on ? svgIcon('check', 14, 'currentColor') : ''}</span>`;
    row.addEventListener('click', () => {
      if (t.id === 'event') {
        state.evDraft.selectedTypes = ['event'];
      } else {
        const cur = state.evDraft.selectedTypes;
        const next = cur.includes(t.id) ? cur.filter((x) => x !== t.id) : [...cur.filter((x) => x !== 'event'), t.id];
        state.evDraft.selectedTypes = next.length ? next : ['event'];
      }
      renderEventModalTypes();
      openTypeSheet();
    });
    list.appendChild(row);
  });

  const createBtn = document.createElement('button');
  createBtn.type = 'button';
  createBtn.className = 'type-row dashed';
  createBtn.innerHTML = `
    <span class="type-row-ico" style="background:transparent;color:var(--accent-me)">${svgIcon('plus', 24)}</span>
    <span style="flex:1">
      <div style="font-weight:600;font-size:0.875rem;color:var(--accent-me)">Crear tipo nuevo</div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:2px">Nombre, icono y repetición</div>
    </span>`;
  createBtn.addEventListener('click', () => {
    closeTypeSheet();
    openTypeCreateSheet();
  });
  list.appendChild(createBtn);

  $('type-sheet').classList.remove('hidden');
  navReconcile();
}

function closeTypeSheet() {
  if (!isVisible('type-sheet')) return;
  $('type-sheet').classList.add('hidden');
  navReconcile();
}

function renderTypeCreateUI() {
  const iconsWrap = $('tc-icons');
  iconsWrap.innerHTML = '';
  PICK_ICONS.forEach((k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ico-choice${state.tcState.ic === k ? ' sel' : ''}`;
    b.setAttribute('aria-label', `Icono ${k}`);
    b.innerHTML = appIcon(k, 20);
    b.addEventListener('click', () => {
      state.tcState.ic = k;
      renderTypeCreateUI();
    });
    iconsWrap.appendChild(b);
  });

  const unitsWrap = $('tc-units');
  unitsWrap.innerHTML = '';
  [
    ['none', 'Nunca'],
    ['day', 'Día'],
    ['week', 'Semana'],
    ['month', 'Mes'],
    ['year', 'Año'],
  ].forEach(([u, lbl]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `seg-btn${state.tcState.unit === u ? ' active' : ''}`;
    b.textContent = lbl;
    b.addEventListener('click', () => {
      state.tcState.unit = u;
      renderTypeCreateUI();
    });
    unitsWrap.appendChild(b);
  });

  const everyWrap = $('tc-every-wrap');
  const sum = $('tc-summary');
  if (state.tcState.unit === 'none') {
    everyWrap.classList.add('hidden');
    sum.textContent = 'Solo ocurrirá una vez';
  } else {
    everyWrap.classList.remove('hidden');
    $('tc-every-val').textContent = String(state.tcState.every);
    $('tc-every-unit').textContent = UNIT_WORDS[state.tcState.unit][state.tcState.every === 1 ? 0 : 1];
    sum.innerHTML = `<span style="color:var(--accent-me)">${svgIcon('repeat', 14)}</span><span>${escapeHTML(
      repeatLabel({ unit: state.tcState.unit, every: state.tcState.every })
    )}</span>`;
  }
}

function openTypeCreateSheet() {
  state.tcState = { ic: 'gift', unit: 'year', every: 1 };
  $('tc-name').value = '';
  renderTypeCreateUI();
  $('type-create-sheet').classList.remove('hidden');
  navReconcile();
}

function closeTypeCreateSheet() {
  if (!isVisible('type-create-sheet')) return;
  $('type-create-sheet').classList.add('hidden');
  navReconcile();
}

async function handleEventFormSubmit(e) {
  e.preventDefault();
  if (!state.evDraft || state.evSaving) return;

  const title = $('ev-title').value.trim();
  const date = $('ev-date').value;
  const time = $('ev-time').value;
  const notes = $('ev-notes').value.trim();
  const countdown = $('ev-countdown').checked;

  if (!title) {
    await appAlert('Escribe al menos un título.', 'warning');
    return;
  }
  if (!date) {
    await appAlert('Elige la fecha del evento.', 'warning');
    return;
  }

  const { editingId, origImages, wishId, selectedTypes, icon, pendingImages } = state.evDraft;
  const imagesChanged = editingId
    ? origImages.length !== pendingImages.length || pendingImages.some((m, i) => m !== origImages[i])
    : pendingImages.length > 0;

  if (imagesChanged && !navigator.onLine) {
    await appAlert(
      'Sin conexión: para guardar fotos o videos necesitas Internet. Puedes guardar el evento sin archivos o intentarlo cuando vuelvas a tener conexión.',
      'warning'
    );
    return;
  }

  if (imagesChanged && estimateSerializedMediaBytes(pendingImages) > 900000) {
    await appAlert(
      'Los archivos pesan demasiado para un solo evento (límite ~1 MB en el documento). Quita algunos archivos.',
      'warning'
    );
    return;
  }

  state.evSaving = true;
  const saveBtn = $('save-event-btn');
  saveBtn.disabled = true;
  saveBtn.textContent = 'Guardando…';
  $('cancel-event-btn').disabled = true;
  $('cancel-event-x').disabled = true;

  let degradedCount = 0;
  let firstErr = null;

  try {
    let finalImages;
    if (!editingId || imagesChanged) {
      const totalSteps = Math.max(
        1,
        pendingImages.reduce((acc, m) => (m && m.blob ? acc + Math.ceil(m.blob.size / MEDIA_CHUNK) : acc), 0)
      );
      let done = 0;
      const finals = [];
      const onStep = () => {
        done++;
        saveBtn.textContent = `Subiendo ${Math.min(99, Math.round((done / totalSteps) * 100))}%`;
      };
      for (const m of pendingImages) {
        if (m && typeof m === 'object' && m.blob) {
          try {
            finals.push(await uploadBig(m, state.currentUID, onStep));
          } catch (err) {
            if (m.type !== 'image') throw err;
            firstErr = firstErr || err;
            saveBtn.textContent = 'Comprimiendo…';
            finals.push(await compressToInline(m.blob, 230000));
            degradedCount++;
          }
        } else {
          finals.push(m);
        }
      }
      if (JSON.stringify(finals).length > 950000) {
        throw new Error('Las fotos siguen siendo demasiado pesadas para un solo evento. Agrega menos fotos.');
      }
      finalImages = finals;
    }

    const payload = {
      date,
      title,
      notes,
      time: time || null,
      type: selectedTypes[0] || 'event',
      types: selectedTypes,
      icon: icon || null,
      countdown,
      ...(finalImages !== undefined ? { images: finalImages } : {}),
    };

    if (editingId) {
      const res = await commitWrite(
        updateDoc(doc(db, 'events', editingId), {
          ...payload,
          lastEditedBy: state.currentUID,
          updatedAt: serverTimestamp(),
        }),
        (msg) => void appAlert(msg, 'error')
      );
      if (res === 'queued') showToast('Guardado en tu dispositivo. Se sincronizará al reconectar.');
    } else {
      const newRef = doc(collection(db, 'events'));
      const res = await commitWrite(
        setDoc(newRef, { ...payload, authorUID: state.currentUID, createdAt: serverTimestamp() }),
        (msg) => void appAlert(msg, 'error')
      );
      if (wishId) {
        commitWrite(updateDoc(doc(db, 'events', wishId), { done: true, doneAt: Date.now(), eventId: newRef.id })).catch(
          () => {}
        );
      }
      if (res === 'queued') showToast('Guardado en tu dispositivo. Se sincronizará al reconectar.');
    }

    if (finalImages) cleanupRemovedBig(origImages, finalImages);
    state.evSaving = false;
    closeEventModal();

    if (degradedCount > 0) {
      await appAlert(
        `${degradedCount} ${
          degradedCount === 1 ? 'foto se guardó comprimida' : 'fotos se guardaron comprimidas'
        } porque no se pudo subir el original.\n\nMotivo: ${errEs(firstErr)}`,
        'warning'
      );
    }
  } catch (err) {
    await appAlert(
      `No se pudo guardar el evento. Revisa tu conexión o reduce el tamaño de los archivos.\n\nMotivo: ${errEs(err)}`,
      'error'
    );
  } finally {
    state.evSaving = false;
    saveBtn.disabled = false;
    saveBtn.textContent = 'Guardar';
    $('cancel-event-btn').disabled = false;
    $('cancel-event-x').disabled = false;
  }
}

async function handleDeleteEvent(ev) {
  const ok = await appConfirm(
    '¿Eliminar este evento? No se puede deshacer. Escribe ELIMINAR para confirmar.',
    { requireWord: 'ELIMINAR', confirmText: 'Eliminar', danger: true }
  );
  if (!ok) return;
  try {
    const res = await commitWrite(deleteDoc(doc(db, 'events', ev.id)), (msg) => void appAlert(msg, 'error'));
    if (res === 'queued') showToast('Se eliminará cuando haya conexión');
    void deleteBigMedia(ev.images);
  } catch (err) {
    await appAlert(writeErrorMessage(err), 'error');
  }
}

// ===== SHARE SHEETS =====
function handleShareEvent(ev) {
  const all = ev.images || [];
  if (all.length > 1) {
    state.photoShareEvent = ev;
    state.photoSelectedIdx = new Set();
    renderPhotoPicker();
    $('photo-sheet').classList.remove('hidden');
    navReconcile();
    return;
  }
  state.sharePending = { ev, items: [all[0]] };
  $('share-mode-sheet').classList.remove('hidden');
  navReconcile();
}

function renderPhotoPicker() {
  const ev = state.photoShareEvent;
  if (!ev || !ev.images) return;
  const grid = $('photo-sheet-grid');
  grid.innerHTML = '';

  ev.images.forEach((m, idx) => {
    const sel = state.photoSelectedIdx.has(idx);
    const cell = document.createElement('div');
    cell.className = `photo-pick-cell${sel ? ' sel' : ''}`;
    cell.appendChild(createMediaThumbEl(m, 'grid'));
    const check = document.createElement('span');
    check.className = 'photo-pick-check';
    cell.appendChild(check);
    cell.addEventListener('click', () => {
      if (state.photoSelectedIdx.has(idx)) state.photoSelectedIdx.delete(idx);
      else state.photoSelectedIdx.add(idx);
      renderPhotoPicker();
    });
    grid.appendChild(cell);
  });

  const btn = $('photo-share-selected');
  const count = state.photoSelectedIdx.size;
  btn.disabled = count === 0;
  btn.textContent = count > 0 ? `Compartir seleccionados (${count})` : 'Selecciona fotos o videos';
}

function closePhotoSheet() {
  if (!isVisible('photo-sheet')) return;
  $('photo-sheet').classList.add('hidden');
  state.photoShareEvent = null;
  state.photoSelectedIdx.clear();
  navReconcile();
}

function closeShareModeSheet() {
  if (!isVisible('share-mode-sheet')) return;
  $('share-mode-sheet').classList.add('hidden');
  navReconcile();
}

// ===== REMINDERS MODAL =====
function openRemindersModal() {
  const typesList = allTypes(state.usersData);
  const items = computeReminders(state.remCfg, state.eventsCache, typesList);
  const fallback = findNextReminder(state.eventsCache, typesList);
  const body = $('reminders-body');
  body.innerHTML = '';

  if (!items.length) {
    body.innerHTML = `
      <div style="text-align:center;padding:32px 12px;font-size:0.875rem;color:var(--text-muted)">
        No hay recordatorios en los próximos <strong style="color:var(--text)">${state.remCfg.days} días</strong>.
        ${
          fallback
            ? `<div style="margin-top:12px">
                 Lo próximo: <strong style="color:var(--text)">${escapeHTML(fallback.o.title)}</strong>
                 <div class="capitalize" style="margin-top:2px">
                   ${escapeHTML(fmtDate(fallback.d, { weekday: 'long', day: 'numeric', month: 'long' }))}
                   ${fallback.i > 0 ? `· en ${fallback.i} ${fallback.i === 1 ? 'día' : 'días'}` : '· hoy'}
                 </div>
               </div>`
            : ''
        }
      </div>`;
  } else {
    const stack = document.createElement('div');
    stack.className = 'stack-2';
    items.forEach((it) => {
      const { ev, diff, kind, years = 0, pending } = it;
      const t = primaryType(ev, typesList);
      const others = sortedTypes(typesOf(ev), typesList)
        .slice(1)
        .filter((x) => x.id !== 'event')
        .map((x) => x.name);
      const when = diff === 0 ? 'Hoy' : diff === 1 ? 'Mañana' : `En ${diff} días`;
      const yrs = `${years} ${years === 1 ? 'año' : 'años'}`;

      let iconName = evIconKey(ev) || t.ic || 'calendar';
      let sub = '';
      if (kind === 'yearly') {
        if (t.id === 'birthday') sub = years > 0 ? `Cumple ${yrs}` : 'Cumpleaños';
        else if (t.id === 'anniversary') sub = years > 0 ? `${yrs} juntos` : 'Aniversario';
        else sub = `${t.name}${years > 0 ? ` · ${yrs}` : ''}`;
        if (others.length) sub += ` · también ${others.join(', ')}`;
      } else if (kind === 'recurring') {
        iconName = t.ic || 'repeat';
        sub = repeatLabel(t.repeat);
      } else if (kind === 'memory') {
        iconName = 'camera';
        sub = `Hace ${yrs} en este día`;
      } else {
        sub = pending ? 'Agrega las fotos de hoy' : ev.time ? ev.time : t.id === 'event' ? 'Próximo evento' : t.name;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'type-row';
      btn.innerHTML = `
        ${appIcon(iconName, 24)}
        <span style="flex:1;min-width:0">
          <div style="font-weight:600;font-size:0.875rem;word-break:break-word">${escapeHTML(ev.title)}</div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px">${escapeHTML(sub)}</div>
        </span>
        ${
          kind !== 'memory'
            ? `<span class="tabular-nums" style="font-size:12px;font-weight:700;text-transform:uppercase;color:var(--accent-me);flex-shrink:0">${when}</span>`
            : ''
        }`;
      btn.addEventListener('click', () => {
        closeRemindersModal();
        openDayModal(dateKey(it.date), it.date);
      });
      stack.appendChild(btn);
    });
    body.appendChild(stack);
  }

  $('reminders-overlay').classList.remove('hidden');
  navReconcile();
}

function closeRemindersModal() {
  if (!isVisible('reminders-overlay')) return;
  $('reminders-overlay').classList.add('hidden');
  navReconcile();
}

// ===== SETTINGS MODAL =====
function openSettingsModal() {
  renderSettingsModal();
  $('settings-overlay').classList.remove('hidden');
  navReconcile();
}

function closeSettingsModal() {
  if (!isVisible('settings-overlay')) return;
  $('settings-overlay').classList.add('hidden');
  navReconcile();
}

function renderSettingsModal() {
  const uid = state.currentUID;
  const email = state.user?.email || '';
  const bioOn = LS.get(bioEnabledKey(uid)) === 'true' && Boolean(LS.get(bioCredKey(uid)));
  const myAccent = getMyProfile()?.accentColor || LS.get(accentColorKey(uid)) || DEFAULT_ME;
  const customTypes = allTypes(state.usersData).filter((t) => Boolean(t.owner));
  const body = $('settings-body');

  body.innerHTML = `
    <section class="settings-section">
      <h3 class="settings-h3"><span class="accent-me-text">${svgIcon('shield', 16)}</span><span>Seguridad</span></h3>
      <label class="check-row">
        <input id="set-bio" type="checkbox" class="checkbox" ${bioOn ? 'checked' : ''} />
        <span style="font-size:0.875rem">Bloquear la app con huella o rostro</span>
      </label>
    </section>

    <section class="settings-section">
      <h3 class="settings-h3"><span class="accent-me-text">${svgIcon('user', 16)}</span><span>Tu perfil</span></h3>
      <div class="stack-2">
        <input id="set-name" type="text" value="${escapeHTML(myDisplayName())}" placeholder="Tu nombre" class="field-input field-input-sm" />
        <button id="set-name-btn" type="button" class="btn btn-primary btn-block" style="min-height:44px">Guardar nombre</button>
        <p style="font-size:12px;color:var(--text-muted)">Tu pareja verá este nombre en el calendario y recuerdos.</p>
        <button id="set-avatar-btn" type="button" class="btn btn-surface btn-block">Cambiar foto de perfil</button>
      </div>
    </section>

    <section class="settings-section">
      <h3 class="settings-h3">Tema de color personal</h3>
      <div id="set-colors" class="color-grid"></div>
      <p style="font-size:12px;color:var(--text-muted);margin-top:10px">Este color identifica tus recuerdos en el calendario compartido.</p>
    </section>

    <section class="settings-section">
      <h3 class="settings-h3"><span class="accent-me-text">${svgIcon('bell', 16)}</span><span>Recordatorios</span></h3>
      <div class="stack-2" style="gap:6px">
        <label class="check-row"><input id="rem-enabled" type="checkbox" class="checkbox" ${state.remCfg.enabled ? 'checked' : ''} /><span style="font-size:0.875rem">Mostrar recordatorios al abrir la app</span></label>
        <label class="check-row"><input id="rem-yearly" type="checkbox" class="checkbox" ${state.remCfg.yearly ? 'checked' : ''} /><span style="font-size:0.875rem">Eventos que se repiten (cumpleaños, aniversarios…)</span></label>
        <label class="check-row"><input id="rem-upcoming" type="checkbox" class="checkbox" ${state.remCfg.upcoming ? 'checked' : ''} /><span style="font-size:0.875rem">Próximos eventos</span></label>
        <label class="check-row"><input id="rem-memories" type="checkbox" class="checkbox" ${state.remCfg.memories ? 'checked' : ''} /><span style="font-size:0.875rem">Recuerdos de años anteriores</span></label>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0;font-size:0.875rem">
          <span>Avisar con anticipación de</span>
          <select id="rem-days" class="field-select">
            ${[1, 3, 7, 14, 30]
              .map((d) => `<option value="${d}" ${state.remCfg.days === d ? 'selected' : ''}>${d} ${d === 1 ? 'día' : 'días'}</option>`)
              .join('')}
          </select>
        </div>
        <button id="set-show-rem-btn" type="button" class="btn btn-surface btn-block">Ver recordatorios ahora</button>
      </div>
    </section>

    <section class="settings-section">
      <h3 class="settings-h3">Tipos de evento</h3>
      <div id="set-custom-types"></div>
      <p style="font-size:12px;color:var(--text-muted);margin-top:10px">Para crear uno nuevo, elige «Crear tipo nuevo» al crear o editar un evento.</p>
    </section>

    <section class="settings-section">
      <h3 class="settings-h3">Datos y respaldo</h3>
      <div class="stack-2">
        <button id="set-export-btn" type="button" class="btn btn-surface btn-block">${svgIcon('download', 16)}<span>Descargar copia de seguridad (JSON)</span></button>
        <button id="set-repair-btn" type="button" class="btn btn-surface btn-block">Limpiar caché de la app</button>
        <button id="set-clear-btn" type="button" class="btn btn-danger-outline btn-block">${svgIcon('trash2', 16)}<span>Eliminar todos los eventos</span></button>
      </div>
    </section>`;

  // Biometric toggle
  const bioChk = body.querySelector('#set-bio');
  bioChk.addEventListener('change', async () => {
    const checked = bioChk.checked;
    if (checked) {
      bioChk.disabled = true;
      try {
        if (!(await isBiometricAvailable())) {
          const e = new Error('unavailable');
          e.name = 'Unavailable';
          throw e;
        }
        await registerBiometric(uid, email);
        LS.set(bioEnabledKey(uid), 'true');
        await appAlert('Bloqueo biométrico activado', 'success');
      } catch (err) {
        bioChk.checked = false;
        LS.remove(bioEnabledKey(uid));
        LS.remove(bioCredKey(uid));
        if (err?.name === 'Unavailable') {
          await appAlert(
            'Este dispositivo o navegador no admite huella dactilar o rostro (requiere HTTPS y bloqueo de pantalla configurado).',
            'warning'
          );
        } else if (err?.name === 'NotAllowedError') {
          await appAlert('Verificación cancelada.', 'info');
        } else {
          await appAlert('No se pudo activar la biometría.', 'error');
        }
      } finally {
        bioChk.disabled = false;
      }
    } else {
      LS.remove(bioEnabledKey(uid));
      LS.remove(bioCredKey(uid));
      await appAlert('Bloqueo desactivado', 'info');
    }
  });

  // Name & avatar
  body.querySelector('#set-name-btn').addEventListener('click', async () => {
    const clean = body.querySelector('#set-name').value.trim();
    if (!clean) {
      await appAlert('Ingresa tu nombre', 'warning');
      return;
    }
    try {
      const res = await commitWrite(
        setDoc(doc(db, 'users', uid), { displayName: clean, email, updatedAt: serverTimestamp() }, { merge: true }),
        (msg) => void appAlert(msg, 'error')
      );
      LS.set(displayNameKey(uid), clean);
      await appAlert(
        res === 'queued' ? 'Nombre guardado. Se sincronizará cuando haya conexión.' : 'Nombre actualizado',
        'success'
      );
    } catch {
      await appAlert('Error al guardar el nombre', 'error');
    }
  });

  body.querySelector('#set-avatar-btn').addEventListener('click', () => $('avatar-input').click());

  // Color swatches
  const colorsGrid = body.querySelector('#set-colors');
  THEME_COLORS.forEach((c) => {
    const active = myAccent.toLowerCase() === c.hex.toLowerCase();
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `color-swatch-btn${active ? ' active' : ''}`;
    b.innerHTML = `<span class="color-box" style="background:${c.hex}"></span><span>${c.label}</span>`;
    b.addEventListener('click', async () => {
      LS.set(accentColorKey(uid), c.hex);
      document.documentElement.style.setProperty('--accent-me', c.hex);
      renderSettingsModal();
      try {
        await commitWrite(
          setDoc(doc(db, 'users', uid), { accentColor: c.hex, updatedAt: serverTimestamp() }, { merge: true }),
          (msg) => void appAlert(msg, 'error')
        );
      } catch {
        await appAlert('Error al guardar el color', 'error');
      }
    });
    colorsGrid.appendChild(b);
  });

  // Reminders prefs
  const saveRemCfg = () => {
    state.remCfg = {
      enabled: body.querySelector('#rem-enabled').checked,
      yearly: body.querySelector('#rem-yearly').checked,
      upcoming: body.querySelector('#rem-upcoming').checked,
      memories: body.querySelector('#rem-memories').checked,
      days: Number(body.querySelector('#rem-days').value),
    };
    LS.set(remCfgKey(uid), JSON.stringify(state.remCfg));
    updateBadges();
  };
  ['#rem-enabled', '#rem-yearly', '#rem-upcoming', '#rem-memories', '#rem-days'].forEach((sel) =>
    body.querySelector(sel).addEventListener('change', saveRemCfg)
  );
  body.querySelector('#set-show-rem-btn').addEventListener('click', () => {
    closeSettingsModal();
    openRemindersModal();
  });

  // Custom event types list
  const ctWrap = body.querySelector('#set-custom-types');
  if (!customTypes.length) {
    ctWrap.innerHTML = '<p style="font-size:12px;color:var(--text-muted)">Aún no hay tipos personalizados.</p>';
  } else {
    customTypes.forEach((t) => {
      const row = document.createElement('div');
      row.className = 'custom-type-row';
      row.innerHTML = `
        <span style="display:flex;align-items:center;gap:8px;min-width:0">
          ${appIcon(t.ic || 'tag', 16)}
          <span style="font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHTML(t.name)}</span>
          <span style="font-size:12px;color:var(--text-muted)">· ${escapeHTML(repeatLabel(t.repeat).toLowerCase())}</span>
        </span>
        ${
          t.owner === uid
            ? '<button type="button" class="btn-small">Eliminar</button>'
            : '<span style="font-size:12px;color:var(--text-muted);flex-shrink:0">de tu pareja</span>'
        }`;
      if (t.owner === uid) {
        row.querySelector('button').addEventListener('click', async () => {
          const ok = await appConfirm(
            `¿Eliminar el tipo «${t.name}»? Los eventos que lo usan se mostrarán como evento normal.`,
            { confirmText: 'Eliminar', danger: true }
          );
          if (!ok) return;
          const mine = (getMyProfile()?.eventTypes || []).filter((x) => x.id !== t.id);
          await commitWrite(
            setDoc(doc(db, 'users', uid), { eventTypes: mine, updatedAt: serverTimestamp() }, { merge: true }),
            (msg) => void appAlert(msg, 'error')
          );
          renderSettingsModal();
        });
      }
      ctWrap.appendChild(row);
    });
  }

  // Export, repair & clear all
  body.querySelector('#set-export-btn').addEventListener('click', () => {
    const json = JSON.stringify(
      { events: state.eventsCache, exportedAt: new Date().toISOString(), user: email },
      null,
      2
    );
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `together-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  body.querySelector('#set-repair-btn').addEventListener('click', async () => {
    const ok = await appConfirm(
      'Se borrará la caché de la app y se recargará. Tus eventos y tu sesión no se pierden.',
      { confirmText: 'Limpiar caché' }
    );
    if (!ok) return;
    clearMediaMemoryCaches();
    try {
      if (navigator.serviceWorker) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // Ignore
    }
    window.location.reload();
  });

  body.querySelector('#set-clear-btn').addEventListener('click', async () => {
    const ok = await appConfirm(
      `Se borrarán TODOS los eventos (${state.eventsCache.length}). No se puede deshacer. Escribe ELIMINAR TODO para confirmar.`,
      { requireWord: 'ELIMINAR TODO', confirmText: 'Eliminar todo', danger: true }
    );
    if (!ok) return;
    let failed = 0;
    let lastErr = null;
    for (const ev of state.eventsCache.slice()) {
      try {
        await commitWrite(deleteDoc(doc(db, 'events', ev.id)));
        void deleteBigMedia(ev.images);
      } catch (err) {
        failed++;
        lastErr = err;
      }
    }
    if (failed) {
      await appAlert(`No se pudieron eliminar ${failed} evento(s). ${writeErrorMessage(lastErr)}`, 'error');
    } else {
      await appAlert('Eventos eliminados', 'success');
    }
  });
}

// ===== LIGHTBOX =====
const fmtSec = (s) => {
  const sec = Number.isFinite(s) && s > 0 ? Math.floor(s) : 0;
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

let lbLoadToken = 0;
let lbScrubbing = false;
const lbTouch = {
  on: false,
  sx: 0,
  sy: 0,
  pinch: null,
  pan: null,
  pinchUsed: false,
  moved: false,
  tapT: 0,
  tapX: 0,
  tapY: 0,
  lastTap: { t: 0, x: 0, y: 0 },
};
let lbSwiped = false;

function lbApplyTransform(anim) {
  const img = $('lb-img');
  const z = state.lbZoom;
  img.style.transition = anim ? 'transform 0.22s ease-out' : 'none';
  img.style.transform = `translate(${z.x}px, ${z.y}px) scale(${z.s})`;
}

function lbResetZoom(anim) {
  state.lbZoom = { s: 1, x: 0, y: 0 };
  lbApplyTransform(anim);
}

function lbClampPan() {
  const img = $('lb-img');
  const z = state.lbZoom;
  const mx = (img.offsetWidth * (z.s - 1)) / 2;
  const my = (img.offsetHeight * (z.s - 1)) / 2;
  z.x = Math.max(-mx, Math.min(mx, z.x));
  z.y = Math.max(-my, Math.min(my, z.y));
}

function lbToggleZoom(x, y) {
  const img = $('lb-img');
  if (state.lbZoom.s > 1) {
    lbResetZoom(true);
    return;
  }
  const r = img.getBoundingClientRect();
  const k = 2.5;
  state.lbZoom = {
    s: k,
    x: -(x - (r.left + r.width / 2)) * (k - 1),
    y: -(y - (r.top + r.height / 2)) * (k - 1),
  };
  lbClampPan();
  lbApplyTransform(true);
}

function openLightbox(list, index = 0) {
  if (!list || !list.length) return;
  state.lbList = list;
  state.lbIndex = index;
  $('lightbox').classList.remove('hidden');
  renderLightboxItem();
  navReconcile();
}

function closeLightbox() {
  if (!isVisible('lightbox')) return;
  lbLoadToken++;
  const v = $('lb-video');
  v.pause();
  v.removeAttribute('src');
  v.load();
  $('lightbox').classList.add('hidden');
  state.lbList = null;
  navReconcile();
}

function stepLightbox(delta) {
  if (!state.lbList || state.lbList.length < 2) return;
  const next = state.lbIndex + delta;
  if (next < 0 || next >= state.lbList.length) return;
  state.lbIndex = next;
  renderLightboxItem();
}

function renderLightboxItem() {
  const list = state.lbList;
  if (!list) return;
  const media = list[state.lbIndex];
  if (!media) return;

  const token = ++lbLoadToken;
  const isVid = !isImageMedia(media);
  const img = $('lb-img');
  const vidWrap = $('lb-video-wrap');
  const vid = $('lb-video');
  const loading = $('lb-loading');

  lbResetZoom(false);
  $('lb-prev').classList.toggle('hidden', list.length <= 1 || state.lbIndex <= 0);
  $('lb-next').classList.toggle('hidden', list.length <= 1 || state.lbIndex >= list.length - 1);

  const dotsWrap = $('lb-dots');
  dotsWrap.innerHTML = '';
  if (list.length > 1) {
    dotsWrap.classList.remove('hidden');
    list.forEach((_, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `lb-dot${i === state.lbIndex ? ' active' : ''}`;
      b.setAttribute('aria-label', `Ver elemento ${i + 1}`);
      b.addEventListener('click', () => {
        state.lbIndex = i;
        renderLightboxItem();
      });
      dotsWrap.appendChild(b);
    });
  } else {
    dotsWrap.classList.add('hidden');
  }

  loading.classList.remove('hidden');
  if (isVid) {
    img.classList.add('hidden');
    vidWrap.classList.remove('hidden');
    vid.pause();
    vid.removeAttribute('src');
    vid.poster = (typeof media === 'object' && media.thumb) || '';
    $('lb-big-play').classList.remove('hidden');
    $('lb-play-btn').innerHTML = svgIcon('play', 18, '#ffffff');
    $('lb-cur-time').textContent = '0:00';
    $('lb-dur-time').textContent = '0:00';
    $('lb-scrub').value = '0';

    fullUrlFor(media)
      .then((url) => {
        if (token !== lbLoadToken) return;
        vid.src = url;
      })
      .catch(() => {
        if (token === lbLoadToken) showToast('No se pudo cargar el video');
      })
      .finally(() => {
        if (token === lbLoadToken) loading.classList.add('hidden');
      });
  } else {
    vid.pause();
    vid.removeAttribute('src');
    vidWrap.classList.add('hidden');
    img.classList.remove('hidden');
    const preview = peekThumb(media);
    if (preview) img.src = preview;
    else img.removeAttribute('src');

    fullUrlFor(media)
      .then(async (url) => {
        if (token !== lbLoadToken) return;
        const pre = new Image();
        pre.src = url;
        try {
          await pre.decode();
        } catch {
          // fallback
        }
        if (token === lbLoadToken) img.src = url;
      })
      .catch(() => {
        if (token === lbLoadToken) showToast('No se pudo cargar la foto');
      })
      .finally(() => {
        if (token === lbLoadToken) loading.classList.add('hidden');
      });
  }
}

// ===== AUTH & FIRESTORE SUBSCRIPTIONS =====
function resetSignedOutState() {
  state.unsubs.forEach((u) => u());
  state.unsubs = [];
  clearTimeout(state.fallbackTimer);
  state.user = null;
  state.currentUID = '';
  state.bioLocked = false;
  state.eventsCache = [];
  state.eventsMap = new Map();
  state.eventsReady = false;
  state.usersData = {};
  state.socialDocs = [];
  state.remindersAutoShown = false;
  state.socialKnownIds.clear();
  clearMediaMemoryCaches();
  document.documentElement.style.setProperty('--accent-me', DEFAULT_ME);
  document.documentElement.style.setProperty('--accent-other', DEFAULT_OTHER);
}

function renderRootView() {
  const splash = $('auth-splash');
  const login = $('login-screen');
  const bio = $('biometric-lock');
  const shell = $('app-shell');

  if (!state.authInitialized) {
    splash.classList.remove('hidden');
    login.classList.add('hidden');
    bio.classList.add('hidden');
    shell.classList.add('hidden');
    return;
  }
  splash.classList.add('hidden');

  if (!state.user) {
    login.classList.remove('hidden');
    bio.classList.add('hidden');
    shell.classList.add('hidden');
    return;
  }

  login.classList.add('hidden');
  if (state.bioLocked) {
    bio.classList.remove('hidden');
    shell.classList.add('hidden');
  } else {
    bio.classList.add('hidden');
    shell.classList.remove('hidden');
  }
}

function startActiveSession() {
  const uid = state.currentUID;
  const user = state.user;
  if (!uid || !user || state.bioLocked) return;

  try {
    state.seenIds = new Set(JSON.parse(LS.get(seenIdsKey(uid)) || '[]'));
  } catch {
    state.seenIds = new Set();
  }

  let since = Number(LS.get(seenSinceKey(uid)));
  if (!since) {
    since = Date.now();
    LS.set(seenSinceKey(uid), String(since));
  }
  state.seenSince = since;

  try {
    const parsed = JSON.parse(LS.get(remCfgKey(uid)) || '{}');
    state.remCfg = { enabled: true, days: 14, yearly: true, upcoming: true, memories: true, ...parsed };
  } catch {
    state.remCfg = { enabled: true, days: 14, yearly: true, upcoming: true, memories: true };
  }

  if (!LS.get(msgReadKey(uid))) LS.set(msgReadKey(uid), String(Date.now()));

  const fallbackName = (user.email || 'usuario').split('@')[0];
  getDoc(doc(db, 'users', uid))
    .then((snap) => {
      if (snap.exists()) {
        const d = snap.data();
        if (d.displayName) LS.set(displayNameKey(uid), d.displayName);
        if (d.accentColor) LS.set(accentColorKey(uid), d.accentColor);
      } else {
        void setDoc(
          doc(db, 'users', uid),
          { displayName: fallbackName, email: user.email, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }
    })
    .catch(() => {});

  syncAccentsAndHeader();
  renderCalendar();

  state.unsubs.forEach((u) => u());
  state.unsubs = [];

  const unsubEvents = onSnapshot(
    query(collection(db, 'events'), orderBy('date')),
    (qs) => {
      const list = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id));
      state.eventsCache = list;
      state.eventsMap = new Map(list.map((e) => [e.id, e]));
      state.eventsReady = true;

      if (!state.remindersAutoShown) {
        state.remindersAutoShown = true;
        if (state.remCfg.enabled) {
          const typesList = allTypes(state.usersData);
          const rems = computeReminders(state.remCfg, list, typesList);
          if (rems.length > 0) {
            setTimeout(() => openRemindersModal(), 700);
          } else {
            const fb = findNextReminder(list, typesList);
            if (fb) {
              const when = fb.i === 0 ? 'hoy' : fb.i === 1 ? 'mañana' : `en ${fb.i} días`;
              setTimeout(
                () => showToast(`Sin recordatorios próximos · Siguiente: ${fb.o.title} (${when})`, 4500),
                1200
              );
            }
          }
        }
      }

      updateBadges();
      renderCalendar();
      if (state.activeTab === 'feed-view') renderFeed();
      if (state.activeTab === 'home-view') renderHome();
      if (state.activeTab === 'wish-view') renderWish();
      if (state.selectedDay) renderDayModal();
    },
    (err) => {
      state.eventsReady = true;
      renderCalendar();
      showToast(
        err?.code === 'permission-denied'
          ? 'Firebase no permite leer los eventos (revisa las reglas de Firestore).'
          : 'No se pudieron cargar los eventos.',
        5000
      );
    }
  );

  const unsubUsers = onSnapshot(
    query(collection(db, 'users')),
    (qs) => {
      const next = {};
      qs.forEach((d) => {
        next[d.id] = d.data();
      });
      state.usersData = next;
      syncAccentsAndHeader();
      updateBadges();
      renderCalendar();
      if (state.activeTab === 'feed-view') renderFeed();
      if (state.activeTab === 'home-view') renderHome();
      if (state.activeTab === 'wish-view') renderWish();
      if (state.selectedDay) renderDayModal();
    },
    () => {}
  );

  const unsubSocial = onSnapshot(
    query(collection(db, 'events'), orderBy('ts')),
    (qs) => {
      const items = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
      const lastRead = Number(LS.get(msgReadKey(uid)) || 0);
      const freshMsgs = [];

      items.forEach((item) => {
        if (
          state.socialKnownIds.size > 0 &&
          !state.socialKnownIds.has(item.id) &&
          item.kind === 'msg' &&
          item.authorUID !== uid &&
          (item.ts || 0) > lastRead
        ) {
          freshMsgs.push(item);
        }
        state.socialKnownIds.add(item.id);
      });

      state.socialDocs = items;
      markMessagesReadIfVisible();
      updateBadges();
      if (state.activeTab === 'home-view') renderHome();
      if (state.activeTab === 'wish-view') renderWish();

      if (freshMsgs.length > 0 && !(state.activeTab === 'home-view' && !document.hidden)) {
        const last = freshMsgs[freshMsgs.length - 1];
        const sender = state.usersData[last.authorUID]?.displayName || 'Tu pareja';
        const text = freshMsgs.length > 1 ? `${freshMsgs.length} mensajes nuevos` : `${sender}: ${last.text}`;
        if (document.hidden) {
          if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
            navigator.serviceWorker.ready
              .then((r) => r.showNotification('Together', { body: text, icon: './pwa-192x192.png', tag: 'together-msg' }))
              .catch(() => {});
          }
        } else {
          showToast(text, 4500);
        }
      }
    },
    () => {}
  );

  state.unsubs.push(unsubEvents, unsubUsers, unsubSocial);
  state.fallbackTimer = setTimeout(() => {
    if (!state.eventsReady) {
      state.eventsReady = true;
      renderCalendar();
    }
  }, 6000);
}

async function doSignOut() {
  try {
    if (state.currentUID) {
      LS.remove(bioEnabledKey(state.currentUID));
      LS.remove(bioCredKey(state.currentUID));
      LS.remove(`deviceKey_${state.currentUID}`);
    }
    await signOut(auth);
  } catch {
    await appAlert('Error al cerrar sesión', 'error');
  }
}

// ===== EVENT LISTENERS & INIT =====
hydrateStaticIcons();
window.__togetherBooted = true;

// Service Worker registration (disabled in dev preview so edits always appear immediately)
if ('serviceWorker' in navigator && !window.__togetherIsDevPreview) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              nw.postMessage({ type: 'SKIP_WAITING' });
              let last = 0;
              try {
                last = Number(sessionStorage.getItem('together_sw_reload') || 0);
              } catch {}
              if (Date.now() - last > 60000) {
                try {
                  sessionStorage.setItem('together_sw_reload', String(Date.now()));
                } catch {}
                setTimeout(() => window.location.reload(), 400);
              }
            }
          });
        });
      })
      .catch(() => {});
  });
}

// PWA Install Button
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (isIOS && !isStandalone) $('install-btn').classList.remove('hidden');

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredPrompt = e;
  $('install-btn').classList.remove('hidden');
});
window.addEventListener('appinstalled', () => {
  state.deferredPrompt = null;
  $('install-btn').classList.add('hidden');
});

$('install-btn').addEventListener('click', async () => {
  if (state.deferredPrompt) {
    await state.deferredPrompt.prompt();
    await state.deferredPrompt.userChoice;
    state.deferredPrompt = null;
    $('install-btn').classList.add('hidden');
  } else {
    await appAlert(
      'Para instalar Together en iPhone o iPad, toca el botón Compartir de Safari y elige «Agregar a inicio».',
      'info'
    );
  }
});

// Online / Offline indicator
function syncOnlineUI(notify) {
  const on = navigator.onLine;
  $('offline-pill').classList.toggle('hidden', on);
  if (notify && state.user && !state.bioLocked) {
    showToast(
      on ? 'Conexión restablecida' : 'Sin conexión: puedes ver tus recuerdos, pero no subir fotos ni videos'
    );
  }
}
syncOnlineUI(false);
window.addEventListener('online', () => syncOnlineUI(true));
window.addEventListener('offline', () => syncOnlineUI(true));

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    state.hiddenAt = Date.now();
    return;
  }
  markMessagesReadIfVisible();
  if (state.user && !state.bioLocked && state.hiddenAt && Date.now() - state.hiddenAt > 120000) {
    state.remindersAutoShown = false;
  }
});

// Login form & forgot password
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('login-email').value.trim();
  const password = $('login-password').value;
  if (!email || !password) return;

  const errEl = $('login-error');
  if (!navigator.onLine) {
    errEl.textContent = 'Sin conexión: necesitas Internet la primera vez que inicias sesión en este dispositivo.';
    errEl.classList.remove('hidden');
    return;
  }

  errEl.classList.add('hidden');
  const btn = $('login-submit');
  btn.disabled = true;
  btn.textContent = 'Ingresando…';
  const slow = setTimeout(() => {
    errEl.textContent = 'Está tardando más de lo normal… revisa tu conexión a Internet.';
    errEl.classList.remove('hidden');
  }, 10000);

  try {
    await signInWithEmailAndPassword(auth, email, password);
    errEl.classList.add('hidden');
  } catch (err) {
    errEl.textContent = authErrorMessage(err);
    errEl.classList.remove('hidden');
  } finally {
    clearTimeout(slow);
    btn.disabled = false;
    btn.textContent = 'Ingresar';
  }
});

$('forgot-btn').addEventListener('click', async () => {
  const email = $('login-email').value.trim();
  if (!email) {
    await appAlert('Escribe tu correo arriba y vuelve a tocar «¿Olvidaste tu contraseña?».', 'info');
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    await appAlert(
      `Te enviamos un correo a ${email} para restablecer tu contraseña. Revisa también tu carpeta de spam.`,
      'success'
    );
  } catch (err) {
    await appAlert(authErrorMessage(err), 'error');
  }
});

// Biometric screen buttons
$('bio-unlock-btn').addEventListener('click', async () => {
  const btn = $('bio-unlock-btn');
  const errEl = $('bio-error');
  btn.disabled = true;
  btn.textContent = 'Verificando…';
  errEl.classList.add('hidden');
  try {
    await verifyBiometric(state.currentUID);
    state.bioLocked = false;
    renderRootView();
    startActiveSession();
  } catch (err) {
    errEl.textContent =
      err?.name === 'NotAllowedError'
        ? 'Verificación cancelada o fallida. Intenta de nuevo.'
        : 'No se pudo verificar. Intenta de nuevo o cierra sesión.';
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Desbloquear';
  }
});
$('bio-signout-btn').addEventListener('click', () => void doSignOut());

// Header buttons
$('avatar-btn').addEventListener('click', () => $('avatar-input').click());
$('avatar-input').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || !state.currentUID) return;
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
    await appAlert('Elige una imagen.', 'warning');
    return;
  }
  if (!navigator.onLine) {
    await appAlert('Sin conexión: la foto de perfil necesita Internet para guardarse.', 'warning');
    return;
  }
  try {
    showToast('Guardando foto…', 2500);
    const photo = await makeAvatarDataURL(file);
    const res = await commitWrite(
      setDoc(doc(db, 'users', state.currentUID), { photo, updatedAt: serverTimestamp() }, { merge: true }),
      (msg) => void appAlert(msg, 'error')
    );
    showToast(res === 'queued' ? 'Foto guardada. Se sincronizará cuando haya conexión.' : 'Foto de perfil actualizada');
  } catch (err) {
    await appAlert(`No se pudo cambiar la foto de perfil.\n\nMotivo: ${errEs(err)}`, 'error');
  }
});
$('reminders-btn').addEventListener('click', openRemindersModal);
$('settings-btn').addEventListener('click', openSettingsModal);
$('signout-btn').addEventListener('click', async () => {
  if (await appConfirm('¿Cerrar sesión?', { confirmText: 'Cerrar sesión' })) {
    await doSignOut();
  }
});

// Bottom navigation
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.view));
});

// Calendar navigation & swipe
$('prev-month-btn').addEventListener('click', () => {
  state.slideAnim = 'left';
  state.currentDate = new Date(state.currentDate.getFullYear(), state.currentDate.getMonth() - 1, 1);
  renderCalendar();
});
$('next-month-btn').addEventListener('click', () => {
  state.slideAnim = 'right';
  state.currentDate = new Date(state.currentDate.getFullYear(), state.currentDate.getMonth() + 1, 1);
  renderCalendar();
});
$('today-btn').addEventListener('click', () => {
  const n = new Date();
  const target = new Date(n.getFullYear(), n.getMonth(), 1);
  state.slideAnim = target > state.currentDate ? 'right' : 'left';
  state.currentDate = target;
  renderCalendar();
});

let calSwipeStart = null;
$('month-view').addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1 || isVisible('day-overlay')) {
    calSwipeStart = null;
    return;
  }
  const x = e.touches[0].clientX;
  if (x < 28 || x > window.innerWidth - 28) {
    calSwipeStart = null;
    return;
  }
  calSwipeStart = { x, y: e.touches[0].clientY, t: Date.now() };
});
$('month-view').addEventListener('touchend', (e) => {
  const s = calSwipeStart;
  calSwipeStart = null;
  if (!s) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - s.x;
  const dy = t.clientY - s.y;
  if (Date.now() - s.t > 700) return;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
    state.slideAnim = dx < 0 ? 'right' : 'left';
    state.currentDate = new Date(state.currentDate.getFullYear(), state.currentDate.getMonth() + (dx < 0 ? 1 : -1), 1);
    renderCalendar();
  }
});

// Feed controls
const syncFeedGroupBtns = () => {
  $('feed-grp-month').classList.toggle('active', state.feedGroupBy === 'month');
  $('feed-grp-year').classList.toggle('active', state.feedGroupBy === 'year');
};
syncFeedGroupBtns();

$('feed-grp-month').addEventListener('click', () => {
  state.feedGroupBy = 'month';
  LS.set('feedGroupBy', 'month');
  syncFeedGroupBtns();
  renderFeed();
});
$('feed-grp-year').addEventListener('click', () => {
  state.feedGroupBy = 'year';
  LS.set('feedGroupBy', 'year');
  syncFeedGroupBtns();
  renderFeed();
});

$('feed-search').addEventListener('input', (e) => {
  state.feedQuery = e.target.value;
  state.feedLimit = 12;
  $('feed-search-clear').classList.toggle('hidden', !state.feedQuery);
  renderFeed();
});
$('feed-search-clear').addEventListener('click', () => {
  state.feedQuery = '';
  $('feed-search').value = '';
  $('feed-search-clear').classList.add('hidden');
  renderFeed();
});
document.querySelectorAll('.seg3-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.feedAuthor = btn.dataset.author;
    state.feedLimit = 12;
    document.querySelectorAll('.seg3-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderFeed();
  });
});

// Wishlist controls
async function addWish() {
  const inp = $('wish-input');
  const title = inp.value.trim();
  if (!title) {
    inp.focus();
    return;
  }
  inp.value = '';
  const id = `wl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await commitWrite(
    setDoc(doc(db, 'events', id), {
      kind: 'wish',
      title,
      cat: state.wishCat,
      done: false,
      authorUID: state.currentUID,
      ts: Date.now(),
    }),
    (msg) => void appAlert(msg, 'error')
  );
}
$('wish-add-btn').addEventListener('click', () => void addWish());
$('wish-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    void addWish();
  }
});

// Day modal & Event modal bindings
$('close-day-btn').addEventListener('click', closeDayModal);
$('day-overlay').addEventListener('click', (e) => {
  if (e.target === $('day-overlay')) closeDayModal();
});
$('new-day-event-btn').addEventListener('click', () => {
  if (state.selectedDay) openEventModal({ mode: 'new', date: state.selectedDay.key });
});

$('event-form').addEventListener('submit', handleEventFormSubmit);
$('cancel-event-btn').addEventListener('click', closeEventModal);
$('cancel-event-x').addEventListener('click', closeEventModal);
$('event-overlay').addEventListener('click', (e) => {
  if (e.target === $('event-overlay')) closeEventModal();
});
$('ev-types-trigger').addEventListener('click', openTypeSheet);
$('ev-upload-btn').addEventListener('click', () => $('ev-file-input').click());
$('ev-file-input').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (!files.length || !state.evDraft) return;
  const wrap = $('ev-proc-wrap');
  const bar = $('ev-proc-bar');
  wrap.classList.remove('hidden');
  bar.style.width = '0%';
  for (let i = 0; i < files.length; i++) {
    bar.style.width = `${Math.round(((i + 1) / files.length) * 100)}%`;
    try {
      state.evDraft.pendingImages.push(await processMedia(files[i]));
    } catch (err) {
      await appAlert(`Error al procesar ${files[i].name}${err?.message ? `: ${err.message}` : ''}`, 'error');
    }
  }
  wrap.classList.add('hidden');
  renderEventModalPendingMedia();
});

// Type sheets
$('close-type-sheet').addEventListener('click', closeTypeSheet);
$('done-type-sheet').addEventListener('click', closeTypeSheet);
$('type-sheet').addEventListener('click', (e) => {
  if (e.target === $('type-sheet')) closeTypeSheet();
});

$('close-type-create').addEventListener('click', closeTypeCreateSheet);
$('type-create-sheet').addEventListener('click', (e) => {
  if (e.target === $('type-create-sheet')) closeTypeCreateSheet();
});
$('tc-minus').addEventListener('click', () => {
  state.tcState.every = Math.max(1, state.tcState.every - 1);
  renderTypeCreateUI();
});
$('tc-plus').addEventListener('click', () => {
  state.tcState.every = Math.min(99, state.tcState.every + 1);
  renderTypeCreateUI();
});
$('tc-save-btn').addEventListener('click', async () => {
  const name = $('tc-name').value.trim();
  if (!name) {
    await appAlert('Escribe un nombre para el tipo.', 'warning');
    return;
  }
  const newType = {
    id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    name,
    ic: state.tcState.ic || 'tag',
    repeat: state.tcState.unit === 'none' ? null : { unit: state.tcState.unit, every: state.tcState.every },
  };
  closeTypeCreateSheet();
  const mine = [...(getMyProfile()?.eventTypes || []), newType];
  try {
    await commitWrite(
      setDoc(
        doc(db, 'users', state.currentUID),
        { eventTypes: mine, updatedAt: serverTimestamp() },
        { merge: true }
      ),
      (msg) => void appAlert(msg, 'error')
    );
    if (state.evDraft) {
      state.evDraft.selectedTypes = [...state.evDraft.selectedTypes.filter((x) => x !== 'event'), newType.id];
      renderEventModalTypes();
    }
  } catch (err) {
    await appAlert(writeErrorMessage(err), 'error');
  }
});

// Reminders & Settings close
$('close-reminders-btn').addEventListener('click', closeRemindersModal);
$('reminders-overlay').addEventListener('click', (e) => {
  if (e.target === $('reminders-overlay')) closeRemindersModal();
});
$('close-settings-btn').addEventListener('click', closeSettingsModal);
$('settings-overlay').addEventListener('click', (e) => {
  if (e.target === $('settings-overlay')) closeSettingsModal();
});

// Share sheets
$('close-photo-sheet').addEventListener('click', closePhotoSheet);
$('photo-sheet').addEventListener('click', (e) => {
  if (e.target === $('photo-sheet')) closePhotoSheet();
});
$('photo-share-selected').addEventListener('click', () => {
  const ev = state.photoShareEvent;
  if (!ev || !ev.images) return;
  const items = [...state.photoSelectedIdx].sort((x, y) => x - y).map((i) => ev.images[i]);
  closePhotoSheet();
  state.sharePending = { ev, items };
  $('share-mode-sheet').classList.remove('hidden');
  navReconcile();
});
$('photo-share-all').addEventListener('click', () => {
  const ev = state.photoShareEvent;
  if (!ev || !ev.images) return;
  const items = [...ev.images];
  closePhotoSheet();
  state.sharePending = { ev, items };
  $('share-mode-sheet').classList.remove('hidden');
  navReconcile();
});

$('close-share-mode').addEventListener('click', closeShareModeSheet);
$('share-mode-sheet').addEventListener('click', (e) => {
  if (e.target === $('share-mode-sheet')) closeShareModeSheet();
});
document.querySelectorAll('[data-share-mode]').forEach((btn) => {
  btn.addEventListener('click', () => void executeShareMode(btn.dataset.shareMode));
});

// Lightbox listeners
$('lb-close').addEventListener('click', closeLightbox);
$('lb-prev').addEventListener('click', () => stepLightbox(-1));
$('lb-next').addEventListener('click', () => stepLightbox(1));
$('lb-img').addEventListener('dblclick', (e) => lbToggleZoom(e.clientX, e.clientY));

$('lb-share').addEventListener('click', async (e) => {
  e.stopPropagation();
  const media = state.lbList?.[state.lbIndex];
  if (!media) return;
  try {
    const url = await fullUrlFor(media);
    const blob = await (await fetch(url)).blob();
    const isVid = !isImageMedia(media);
    const ext = blob.type === 'video/webm' ? 'webm' : blob.type.startsWith('video/') ? 'mp4' : 'jpg';
    await shareFile(
      new File([blob], `together-${Date.now()}.${ext}`, {
        type: blob.type || (isVid ? 'video/mp4' : 'image/jpeg'),
      }),
      'Together'
    );
  } catch (err) {
    if (err?.name !== 'AbortError') showToast('No se pudo compartir');
  }
});

const lbVideo = $('lb-video');
const toggleLbPlay = () => {
  if (!lbVideo.src) return;
  if (lbVideo.paused) lbVideo.play().catch(() => {});
  else lbVideo.pause();
};
$('lb-big-play').addEventListener('click', toggleLbPlay);
$('lb-play-btn').addEventListener('click', toggleLbPlay);
lbVideo.addEventListener('play', () => {
  $('lb-big-play').classList.add('hidden');
  $('lb-play-btn').innerHTML = svgIcon('pause', 18, '#ffffff');
});
lbVideo.addEventListener('pause', () => {
  $('lb-big-play').classList.remove('hidden');
  $('lb-play-btn').innerHTML = svgIcon('play', 18, '#ffffff');
});
lbVideo.addEventListener('loadedmetadata', () => {
  $('lb-dur-time').textContent = fmtSec(lbVideo.duration || 0);
});
lbVideo.addEventListener('timeupdate', () => {
  if (lbScrubbing) return;
  $('lb-cur-time').textContent = fmtSec(lbVideo.currentTime);
  $('lb-scrub').value = lbVideo.duration ? String(Math.round((lbVideo.currentTime / lbVideo.duration) * 1000)) : '0';
});
lbVideo.addEventListener('error', () => {
  if (lbVideo.src) showToast('Este video no se puede reproducir aquí');
});

$('lb-scrub').addEventListener('input', (e) => {
  lbScrubbing = true;
  if (lbVideo.duration) $('lb-cur-time').textContent = fmtSec((Number(e.target.value) / 1000) * lbVideo.duration);
});
const finishScrub = () => {
  if (lbVideo.duration) lbVideo.currentTime = (Number($('lb-scrub').value) / 1000) * lbVideo.duration;
  lbScrubbing = false;
};
$('lb-scrub').addEventListener('pointerup', finishScrub);
$('lb-scrub').addEventListener('touchend', finishScrub);

$('lb-mute-btn').addEventListener('click', () => {
  lbVideo.muted = !lbVideo.muted;
  $('lb-mute-btn').innerHTML = svgIcon(lbVideo.muted ? 'volumeX' : 'volume2', 18, '#ffffff');
});

const lbEl = $('lightbox');
lbEl.addEventListener('click', (e) => {
  if (lbSwiped) return;
  if (e.target.closest('[data-lb-keep]')) return;
  if (e.target === $('lb-img')) return;
  if (e.target === lbVideo) {
    toggleLbPlay();
    return;
  }
  closeLightbox();
});

const touchDist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
lbEl.addEventListener('touchstart', (e) => {
  const media = state.lbList?.[state.lbIndex];
  const isVid = media ? !isImageMedia(media) : false;
  if (e.touches.length === 2) {
    lbTouch.on = false;
    lbTouch.pan = null;
    if (!isVid) {
      lbTouch.pinch = { d: touchDist(e.touches[0], e.touches[1]), s: state.lbZoom.s };
      lbTouch.pinchUsed = true;
    }
    return;
  }
  if (e.touches.length !== 1) {
    lbTouch.on = false;
    return;
  }
  const t = e.touches[0];
  lbTouch.pinchUsed = false;
  lbTouch.moved = false;
  lbTouch.tapT = Date.now();
  lbTouch.tapX = lbTouch.sx = t.clientX;
  lbTouch.tapY = lbTouch.sy = t.clientY;
  lbTouch.on = state.lbZoom.s <= 1 && !e.target.closest('[data-lb-keep]');
  lbTouch.pan =
    state.lbZoom.s > 1 ? { x: t.clientX, y: t.clientY, ox: state.lbZoom.x, oy: state.lbZoom.y } : null;
});
lbEl.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length === 2 && lbTouch.pinch) {
      e.preventDefault();
      state.lbZoom.s = Math.min(4, Math.max(1, (lbTouch.pinch.s * touchDist(e.touches[0], e.touches[1])) / lbTouch.pinch.d));
      lbClampPan();
      lbApplyTransform(false);
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      if (Math.hypot(t.clientX - lbTouch.tapX, t.clientY - lbTouch.tapY) > 8) lbTouch.moved = true;
      if (lbTouch.pan) {
        e.preventDefault();
        state.lbZoom.x = lbTouch.pan.ox + (t.clientX - lbTouch.pan.x);
        state.lbZoom.y = lbTouch.pan.oy + (t.clientY - lbTouch.pan.y);
        lbClampPan();
        lbApplyTransform(false);
      }
    }
  },
  { passive: false }
);
lbEl.addEventListener('touchend', (e) => {
  const media = state.lbList?.[state.lbIndex];
  const isVid = media ? !isImageMedia(media) : false;
  if (e.touches.length < 2 && lbTouch.pinch) {
    lbTouch.pinch = null;
    if (state.lbZoom.s < 1.05) lbResetZoom(true);
    else {
      lbClampPan();
      lbApplyTransform(true);
    }
  }
  if (e.touches.length === 0) {
    lbTouch.pan = null;
    if (!lbTouch.pinchUsed && !lbTouch.moved && Date.now() - lbTouch.tapT < 300) {
      const t = e.changedTouches[0];
      const now = Date.now();
      if (now - lbTouch.lastTap.t < 320 && Math.hypot(t.clientX - lbTouch.lastTap.x, t.clientY - lbTouch.lastTap.y) < 40 && !isVid) {
        lbTouch.lastTap.t = 0;
        lbToggleZoom(t.clientX, t.clientY);
      } else {
        lbTouch.lastTap = { t: now, x: t.clientX, y: t.clientY };
      }
    }
    if (lbTouch.on && !lbTouch.pinchUsed) {
      lbTouch.on = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - lbTouch.sx;
      const dy = t.clientY - lbTouch.sy;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        lbSwiped = true;
        setTimeout(() => {
          lbSwiped = false;
        }, 350);
        stepLightbox(dx < 0 ? 1 : -1);
      }
    }
  }
});

// Global Escape / Arrow keys
window.addEventListener('keydown', (e) => {
  if (isVisible('app-dialog')) {
    if (e.key === 'Escape') {
      e.preventDefault();
      activeDialogResolve && activeDialogResolve(false);
    }
    return;
  }
  if (isVisible('lightbox')) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeLightbox();
    } else if (e.key === 'ArrowRight') stepLightbox(1);
    else if (e.key === 'ArrowLeft') stepLightbox(-1);
    return;
  }
  if (e.key !== 'Escape') return;
  if (isVisible('type-create-sheet')) closeTypeCreateSheet();
  else if (isVisible('type-sheet')) closeTypeSheet();
  else if (isVisible('share-mode-sheet')) closeShareModeSheet();
  else if (isVisible('photo-sheet')) closePhotoSheet();
  else if (isVisible('event-overlay')) closeEventModal();
  else if (isVisible('settings-overlay')) closeSettingsModal();
  else if (isVisible('reminders-overlay')) closeRemindersModal();
  else if (isVisible('day-overlay')) closeDayModal();
});

// Listen to Firebase Auth with failsafe timeout so splash never blocks forever
const authInitFailsafe = setTimeout(() => {
  if (!state.authInitialized) {
    state.authInitialized = true;
    renderRootView();
  }
}, 4000);

onAuthStateChanged(auth, (fbUser) => {
  clearTimeout(authInitFailsafe);
  state.authInitialized = true;
  if (fbUser) {
    LS.set('together_last_session', '1');
    state.user = fbUser;
    state.currentUID = fbUser.uid;
    const savedColor = LS.get(accentColorKey(fbUser.uid));
    if (savedColor) document.documentElement.style.setProperty('--accent-me', savedColor);

    let bioOn = LS.get(bioEnabledKey(fbUser.uid)) === 'true';
    if (bioOn && !LS.get(bioCredKey(fbUser.uid))) {
      LS.remove(bioEnabledKey(fbUser.uid));
      bioOn = false;
    }
    state.bioLocked = bioOn;
    renderRootView();
    if (!bioOn) startActiveSession();
  } else {
    LS.remove('together_last_session');
    resetSignedOutState();
    renderRootView();
  }
});
