/* Compras AgroDávila · Sincronización en la nube con Firebase (Cloud Firestore + Google Auth).
   Usa Firebase JS SDK modular v10 desde CDN con persistencia sin conexión.
   Si el usuario no inició sesión con Google, todo sigue funcionando localmente (localStorage). */
"use strict";
(function () {
  const VERSION_SDK = "10.12.2";
  const CDN_BASE = `https://www.gstatic.com/firebasejs/${VERSION_SDK}`;
  const RAIZ = "espacios/agrodavila";
  const LS_CAPA = "compras_wa_v1";
  const LS_TEL = "agd_tel_proveedores";
  const LS_KRALJIC = "agd_kraljic";
  const LS_PASOS = "agd_pasos";
  const LS_CHECKLIST = "agd_checklist_v1";
  const LS_HISTORIAL = "agd_checklist_hist_v1";
  const LS_FRESCURA = "agd_frescura_fuentes_v1";
  const LS_SEGUIMIENTO = "agd_seguimiento_v1";
  const COLS_51_AGRO = [
    "Pedido", "Línea", "OC (código)", "Finca", "Región", "Hectáreas", "Semana", "Producto", "Categoría",
    "Ingrediente activo", "Cantidad", "Unidad", "Urgencia", "Estado (código)", "Solicitó", "Revisó campo",
    "F. pedido", "F. revisión campo", "F. 1ª cotización", "F. última cotización", "F. selección proveedor",
    "F. autorización", "N° cotizaciones", "Precio unit. elegido", "Precio unit. mínimo", "Precio unit. máximo",
    "Precio unit. promedio", "Proveedor", "Días entrega ofrecidos", "Tipo de pago", "Días crédito", "F. OC creada",
    "F. pago programada", "Pago programado el", "OK Lola (día)", "OK Daniela (día)", "OK Gerencia (día)",
    "F. pago aprobado (3 OK)", "N° OC", "F. registro N° OC", "F. check final", "F. pago realizado", "F. entrega",
    "Estado OC", "Corrección", "Motivo rechazo", "Motivo anulación", "F. anulación", "Comentario compras",
    "Comentario contabilidad", "Última edición"
  ];

  let modApp = null, modAuth = null, modFs = null;
  let app = null, auth = null, db = null;
  let usuarioActual = null;
  let promesaInicio = null;
  let oyentesEstado = [];
  let unsubBorradores = null, unsubTelefonos = null, unsubAjustes = null, unsubSeguimiento = null;

  function configLista() {
    const cfg = window.AGD_FIREBASE_CONFIG;
    return !!(cfg && cfg.apiKey && cfg.projectId);
  }

  function esMovil() {
    return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || "") ||
      (window.matchMedia && window.matchMedia("(max-width: 760px)").matches);
  }

  function chatIdSeguro(chat) {
    const s = String(chat || "").trim();
    if (!s) return "";
    try {
      const bytes = new TextEncoder().encode(s);
      let bin = "";
      bytes.forEach(b => { bin += String.fromCharCode(b); });
      return "c_" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    } catch (e) {
      return "c_" + encodeURIComponent(s).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
    }
  }

  function msFecha(iso) {
    if (!iso) return 0;
    const t = Date.parse(iso);
    return isNaN(t) ? 0 : t;
  }

  function notificarEstado() {
    const est = estado();
    oyentesEstado.forEach(fn => { try { fn(est); } catch (e) {} });
  }

  async function inicializar() {
    if (!configLista()) return false;
    if (promesaInicio) return promesaInicio;
    promesaInicio = (async () => {
      try {
        [modApp, modAuth, modFs] = await Promise.all([
          import(`${CDN_BASE}/firebase-app.js`),
          import(`${CDN_BASE}/firebase-auth.js`),
          import(`${CDN_BASE}/firebase-firestore.js`)
        ]);
        const cfg = window.AGD_FIREBASE_CONFIG;
        app = modApp.getApps().length ? modApp.getApp() : modApp.initializeApp(cfg);
        auth = modAuth.getAuth(app);
        try {
          db = modFs.initializeFirestore(app, {
            localCache: modFs.persistentLocalCache({
              tabManager: modFs.persistentMultipleTabManager()
            })
          });
        } catch (e) {
          db = modFs.getFirestore(app);
        }
        // Si el regreso de Google falló (pasa en iPhone cuando se bloquea la ventana), se guarda el motivo para mostrarlo.
        try { await modAuth.getRedirectResult(auth); } catch (e) { errorIngreso = mensajeIngreso(e); }
        await new Promise(resolve => {
          let resuelto = false;
          modAuth.onAuthStateChanged(auth, u => {
            usuarioActual = u || null;
            if (!u) accesoNube = null;
            notificarEstado();
            if (u) verificarAcceso().then(() => notificarEstado());   // sesión guardada: se confirma el permiso en segundo plano
            if (!resuelto) { resuelto = true; resolve(); }
          });
        });
        return true;
      } catch (e) {
        promesaInicio = null;
        return false;
      }
    })();
    return promesaInicio;
  }

  /* ── Permiso real en la nube (16/11/2026) ──
     Entrar con Google no basta: el correo debe estar en la lista de acceso. Antes la app decía «Sincronizado»
     aunque Firestore rechazara todo. null = aún sin comprobar; true/false = comprobado contra el servidor. */
  let accesoNube = null, errorIngreso = "";
  async function verificarAcceso() {
    if (!db || !usuarioActual) return null;
    try {
      const ref = modFs.doc(db, `${RAIZ}/agrocontrol/catalogo_proveedores`);
      await (modFs.getDocFromServer ? modFs.getDocFromServer(ref) : modFs.getDoc(ref));
      accesoNube = true;
    } catch (e) {
      // Solo «permiso denegado» es un no rotundo; sin internet no se sabe todavía.
      accesoNube = (e && e.code === "permission-denied") ? false : accesoNube;
    }
    return accesoNube;
  }
  function mensajeIngreso(err) {
    const c = String((err && err.code) || "");
    return c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request" ? "Se cerró la ventana de Google antes de terminar. Vuelva a tocar «Entrar con Google»."
      : c === "auth/popup-blocked" ? "El navegador bloqueó la ventana de Google. Permita las ventanas emergentes para esta página y vuelva a intentar."
      : c === "auth/network-request-failed" ? "No hay conexión con Google. Revise el internet y vuelva a intentar."
      : c === "auth/unauthorized-domain" ? "Esta dirección de la app no está habilitada para entrar con Google. Use compras-agrodavila.web.app."
      : c === "auth/user-disabled" ? "Esa cuenta de Google está deshabilitada."
      : c === "auth/web-storage-unsupported" || c === "auth/operation-not-supported-in-this-environment" ? "Este navegador no permite entrar con Google aquí (modo privado o navegador dentro de otra app). Abra la página en Chrome o Safari."
      : (err && err.message) || "No se pudo entrar con Google.";
  }

  function estado() {
    return {
      configurado: configLista(),
      autorizado: accesoNube,          // false = el correo no tiene permiso en la nube
      error_ingreso: errorIngreso,
      conectado: !!usuarioActual,
      correo: usuarioActual ? (usuarioActual.email || "") : "",
      nombre: usuarioActual ? (usuarioActual.displayName || "") : "",
      uid: usuarioActual ? (usuarioActual.uid || "") : ""
    };
  }

  function alCambiarEstado(cb) {
    if (typeof cb === "function") {
      oyentesEstado.push(cb);
      inicializar().then(() => { try { cb(estado()); } catch (e) {} });
    }
  }

  async function conectar() {
    if (!configLista()) {
      throw new Error("Falta configurar las credenciales públicas de Firebase en firebase_config.js.");
    }
    const ok = await inicializar();
    if (!ok || !auth) throw new Error("No se pudo cargar Firebase. Revise su conexión a internet.");
    const proveedor = new modAuth.GoogleAuthProvider();
    proveedor.setCustomParameters({ prompt: "select_account" });
    if (esMovil()) {
      try {
        const res = await modAuth.signInWithPopup(auth, proveedor);
        usuarioActual = res.user;
        return await _confirmarIngreso();
      } catch (err) {
        if (err && err.sinPermiso) throw err;
        if (err && (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment")) {
          try { await modAuth.signInWithRedirect(auth, proveedor); } catch (e2) { throw new Error(mensajeIngreso(e2)); }
          return estado();
        }
        throw new Error(mensajeIngreso(err));
      }
    } else {
      let res;
      try { res = await modAuth.signInWithPopup(auth, proveedor); } catch (err) { throw new Error(mensajeIngreso(err)); }
      usuarioActual = res.user;
      return await _confirmarIngreso();
    }
  }
  /** Tras entrar con Google: si el correo no está autorizado, se cierra esa sesión y se dice claramente. */
  async function _confirmarIngreso() {
    errorIngreso = "";
    const ok = await verificarAcceso();
    if (ok === false) {
      const correo = (usuarioActual && usuarioActual.email) || "ese correo";
      try { await modAuth.signOut(auth); } catch (e) {}
      usuarioActual = null; accesoNube = null;
      notificarEstado();
      const e = new Error(`El correo ${correo} no está autorizado para Compras AgroDávila. Entre con el correo autorizado o pida acceso a Wilo.`);
      e.sinPermiso = true;
      throw e;
    }
    notificarEstado();
    return estado();
  }

  function limpiarClavesLocales() {
    [localStorage, sessionStorage].forEach(st => {
      try {
        Object.keys(st).filter(k => k.startsWith("agd_") || k.startsWith("compras_")).forEach(k => st.removeItem(k));
      } catch (e) {}
    });
  }

  function leerFrescuraLocal() {
    try { return JSON.parse(localStorage.getItem(LS_FRESCURA) || "{}"); } catch (e) { return {}; }
  }

  function registrarFrescura(fuente, iso) {
    if (!fuente || !iso) return;
    const actual = leerFrescuraLocal();
    if (!actual[fuente] || msFecha(iso) >= msFecha(actual[fuente])) {
      actual[fuente] = String(iso);
      try { localStorage.setItem(LS_FRESCURA, JSON.stringify(actual)); } catch (e) {}
    }
  }

  async function desconectar() {
    if (unsubBorradores) { try { unsubBorradores(); } catch (e) {} unsubBorradores = null; }
    if (unsubTelefonos) { try { unsubTelefonos(); } catch (e) {} unsubTelefonos = null; }
    if (unsubAjustes) { try { unsubAjustes(); } catch (e) {} unsubAjustes = null; }
    if (unsubChecklist) { try { unsubChecklist(); } catch (e) {} unsubChecklist = null; }
    if (unsubConversaciones) { try { unsubConversaciones(); } catch (e) {} unsubConversaciones = null; }
    if (unsubBandeja) { try { unsubBandeja(); } catch (e) {} unsubBandeja = null; }
    if (unsubSeguimiento) { try { unsubSeguimiento(); } catch (e) {} unsubSeguimiento = null; }
    unsubMatrizVivo.forEach(u => { try { u(); } catch (e) {} });
    unsubMatrizVivo = [];
    Object.keys(_unsubsErp).forEach(k => { try { _unsubsErp[k](); } catch (e) {} delete _unsubsErp[k]; });
    if (auth && modAuth) {
      try { await modAuth.signOut(auth); } catch (e) {}
    }
    if (db && modFs) {
      const inst = db;
      db = null;
      promesaInicio = null;
      try { if (modFs.terminate) await modFs.terminate(inst); } catch (e) {}
      try { if (modFs.clearIndexedDbPersistence) await modFs.clearIndexedDbPersistence(inst); } catch (e) {}
    }
    // «Desconectar sincronización» solo cierra Google: NO borra la sesión de AgroControl, la clave de datos ni los
    // borradores. La limpieza completa la hace «Salir» (ComprasApp.salir), que es quien de verdad cierra todo.
    usuarioActual = null;
    notificarEstado();
  }

  /* ── Borradores: espacios/agrodavila/borradores/{id} ──────────────────────── */
  async function guardarBorrador(id, datosBor) {
    if (!id) return;
    await inicializar();
    if (!db || !usuarioActual) return;
    const ahora = (datosBor && datosBor.actualizado_en) || new Date().toISOString();
    const docRef = modFs.doc(db, `${RAIZ}/borradores/${id}`);
    const carga = {
      estado: (datosBor && datosBor.estado) || "propuesto",
      texto: (datosBor && datosBor.texto) != null ? String(datosBor.texto) : "",
      enviado_en: (datosBor && datosBor.enviado_en) || null,
      actualizado_en: ahora,
      actualizado_por: usuarioActual.email || ""
    };
    try { await modFs.setDoc(docRef, carga, { merge: true }); } catch (e) {}
  }

  async function sincronizarBorradores(CAPA, alActualizar) {
    await inicializar();
    if (!db || !usuarioActual) return null;
    if (unsubBorradores) { try { unsubBorradores(); } catch (e) {} }
    const colRef = modFs.collection(db, `${RAIZ}/borradores`);

    unsubBorradores = modFs.onSnapshot(colRef, snap => {
      let huboCambioLocal = false;
      const remotos = {};
      snap.forEach(d => { remotos[d.id] = d.data(); });

      // 1. De nube a local (gana actualizado_en más reciente)
      Object.keys(remotos).forEach(id => {
        const rem = remotos[id] || {};
        const loc = (CAPA.bor && CAPA.bor[id]) || null;
        const tRem = msFecha(rem.actualizado_en || rem.enviado_en);
        const tLoc = loc ? msFecha(loc.actualizado_en || loc.enviado_en) : -1;
        if (!loc || tRem > tLoc) {
          CAPA.bor[id] = Object.assign({}, loc || {}, {
            estado: rem.estado || (loc && loc.estado) || "propuesto",
            texto: rem.texto != null ? rem.texto : (loc && loc.texto) || "",
            enviado_en: rem.enviado_en || null,
            actualizado_en: rem.actualizado_en || new Date().toISOString(),
            actualizado_por: rem.actualizado_por || ""
          });
          huboCambioLocal = true;
        }
      });

      // 2. De local a nube (subir los que sean más recientes en local o no estén en nube)
      Object.keys(CAPA.bor || {}).forEach(id => {
        const loc = CAPA.bor[id];
        if (!loc) return;
        const rem = remotos[id];
        const tLoc = msFecha(loc.actualizado_en || loc.enviado_en);
        const tRem = rem ? msFecha(rem.actualizado_en || rem.enviado_en) : -1;
        if (!rem || tLoc > tRem) {
          if (!loc.actualizado_en) loc.actualizado_en = loc.enviado_en || new Date().toISOString();
          guardarBorrador(id, loc);
        }
      });

      if (huboCambioLocal) {
        try { localStorage.setItem(LS_CAPA, JSON.stringify(CAPA)); } catch (e) {}
        if (typeof alActualizar === "function") { try { alActualizar(); } catch (e) {} }
      }
    }, () => {});
    return unsubBorradores;
  }

  /* ── Teléfonos: espacios/agrodavila/telefonos/{chatSeguro} ────────────────── */
  function leerMapaTel() {
    try {
      const crudo = JSON.parse(localStorage.getItem(LS_TEL) || "{}");
      const meta = JSON.parse(localStorage.getItem(LS_TEL + "_meta") || "{}");
      return { crudo, meta };
    } catch (e) { return { crudo: {}, meta: {} }; }
  }

  function escribirMapaTel(crudo, meta) {
    try {
      localStorage.setItem(LS_TEL, JSON.stringify(crudo));
      localStorage.setItem(LS_TEL + "_meta", JSON.stringify(meta));
    } catch (e) {}
  }

  async function guardarTelefono(chat, numero) {
    if (!chat) return;
    const ahora = new Date().toISOString();
    const { crudo, meta } = leerMapaTel();
    if (numero) crudo[chat] = numero; else delete crudo[chat];
    meta[chat] = ahora;
    escribirMapaTel(crudo, meta);

    await inicializar();
    if (!db || !usuarioActual) return;
    const idSeg = chatIdSeguro(chat);
    if (!idSeg) return;
    const docRef = modFs.doc(db, `${RAIZ}/telefonos/${idSeg}`);
    try {
      await modFs.setDoc(docRef, {
        chat: String(chat),
        numero: String(numero || ""),
        actualizado_en: ahora
      }, { merge: true });
    } catch (e) {}
  }

  async function sincronizarTelefonos(alActualizar) {
    await inicializar();
    if (!db || !usuarioActual) return null;
    if (unsubTelefonos) { try { unsubTelefonos(); } catch (e) {} }
    const colRef = modFs.collection(db, `${RAIZ}/telefonos`);

    unsubTelefonos = modFs.onSnapshot(colRef, snap => {
      const { crudo, meta } = leerMapaTel();
      let cambio = false;
      const remotosPorChat = {};
      snap.forEach(d => {
        const data = d.data() || {};
        if (data.chat) remotosPorChat[data.chat] = data;
      });

      Object.keys(remotosPorChat).forEach(chat => {
        const rem = remotosPorChat[chat];
        const tRem = msFecha(rem.actualizado_en);
        const tLoc = msFecha(meta[chat]);
        if (tRem > tLoc || (crudo[chat] === undefined && rem.numero)) {
          if (rem.numero) crudo[chat] = rem.numero; else delete crudo[chat];
          meta[chat] = rem.actualizado_en || new Date().toISOString();
          cambio = true;
        }
      });

      Object.keys(crudo).forEach(chat => {
        const rem = remotosPorChat[chat];
        const tLoc = msFecha(meta[chat]);
        const tRem = rem ? msFecha(rem.actualizado_en) : -1;
        if (!rem || tLoc > tRem) {
          const ahora = meta[chat] || new Date().toISOString();
          meta[chat] = ahora;
          const idSeg = chatIdSeguro(chat);
          if (idSeg) {
            modFs.setDoc(modFs.doc(db, `${RAIZ}/telefonos/${idSeg}`), {
              chat,
              numero: String(crudo[chat] || ""),
              actualizado_en: ahora
            }, { merge: true }).catch(() => {});
          }
        }
      });

      if (cambio) {
        escribirMapaTel(crudo, meta);
        if (typeof alActualizar === "function") { try { alActualizar(crudo); } catch (e) {} }
      }
    }, () => {});
    return unsubTelefonos;
  }

  /* ── Ajustes: espacios/agrodavila/ajustes/app ─────────────────────────────── */
  async function guardarAjustes(parcial) {
    await inicializar();
    if (!db || !usuarioActual) return;
    const docRef = modFs.doc(db, `${RAIZ}/ajustes/app`);
    try {
      const kraljic = (parcial && parcial.kraljic) || JSON.parse(localStorage.getItem(LS_KRALJIC) || "{}");
      const pasos = (parcial && parcial.pasos) || JSON.parse(localStorage.getItem(LS_PASOS) || "{}");
      await modFs.setDoc(docRef, {
        kraljic,
        pasos,
        actualizado_en: new Date().toISOString(),
        actualizado_por: usuarioActual.email || ""
      }, { merge: true });
    } catch (e) {}
  }

  async function sincronizarAjustes(alActualizar) {
    await inicializar();
    if (!db || !usuarioActual) return null;
    if (unsubAjustes) { try { unsubAjustes(); } catch (e) {} }
    const docRef = modFs.doc(db, `${RAIZ}/ajustes/app`);
    unsubAjustes = modFs.onSnapshot(docRef, snap => {
      if (!snap.exists()) {
        guardarAjustes({});
        return;
      }
      const data = snap.data() || {};
      let cambio = false;
      try {
        if (data.pasos && typeof data.pasos === "object") {
          const locP = JSON.parse(localStorage.getItem(LS_PASOS) || "{}");
          const mezP = Object.assign({}, locP, data.pasos);
          if (JSON.stringify(mezP) !== JSON.stringify(locP)) {
            localStorage.setItem(LS_PASOS, JSON.stringify(mezP));
            cambio = true;
          }
        }
        if (data.kraljic && typeof data.kraljic === "object") {
          const locK = JSON.parse(localStorage.getItem(LS_KRALJIC) || "{}");
          const mezK = Object.assign({}, locK, data.kraljic);
          if (JSON.stringify(mezK) !== JSON.stringify(locK)) {
            localStorage.setItem(LS_KRALJIC, JSON.stringify(mezK));
            cambio = true;
          }
        }
      } catch (e) {}
      if (cambio && typeof alActualizar === "function") { try { alActualizar(data); } catch (e) {} }
    }, () => {});
    return unsubAjustes;
  }

  /* ── Matriz de proveedores: espacios/agrodavila/proveedores/{proveedorId} ── */
  const LS_MATRIZ = "agd_matriz_proveedores_v1";

  function leerMatrizLocal() {
    try { return JSON.parse(localStorage.getItem(LS_MATRIZ) || "{}"); } catch (e) { return {}; }
  }

  function escribirMatrizLocal(mapa) {
    try { localStorage.setItem(LS_MATRIZ, JSON.stringify(mapa)); } catch (e) {}
  }

  function normalizarProveedor(id, base) {
    const p = base || {};
    const cond = p.condiciones || {};
    return {
      id: String(id || p.id || ""),
      nombre: p.nombre || "",
      razon_social: p.razon_social || "",
      ruc: p.ruc || "",
      contacto: p.contacto || "",
      cargo: p.cargo || "",
      correo: p.correo || "",
      telefono: p.telefono || "",
      ciudad: p.ciudad && p.ciudad !== "—" ? p.ciudad : "",
      zona: p.zona || "",
      cobertura: p.cobertura || "",
      categorias: Array.isArray(p.categorias) ? p.categorias : [],
      condiciones_pago: p.condiciones_pago != null ? p.condiciones_pago : (cond.pago || ""),
      dias_credito: p.dias_credito != null ? Number(p.dias_credito) || 0 : (Number(cond.credito_dias) || 0),
      requisitos_credito: p.requisitos_credito || "",
      ficha_tecnica: Boolean(p.ficha_tecnica),
      fichas_detalle: p.fichas_detalle || "",
      lista_precios: Boolean(p.lista_precios),
      fecha_lista_precios: p.fecha_lista_precios || "",
      garantia: p.garantia || "",
      caducidad_ok: Boolean(p.caducidad_ok),
      estado_datos: ["pendiente", "recibido", "incompleto"].includes(p.estado_datos) ? p.estado_datos : "pendiente",
      notas: p.notas || "",
      chat: p.chat || "",
      actualizado_en: p.actualizado_en || new Date().toISOString(),
      actualizado_por: p.actualizado_por || (usuarioActual ? usuarioActual.email || "" : "local")
    };
  }

  async function guardarProveedorMatriz(id, datos) {
    if (!id) throw new Error("Falta el identificador del proveedor.");
    const ahora = new Date().toISOString();
    const mapa = leerMatrizLocal();
    const previo = mapa[id] || {};
    const limpio = normalizarProveedor(id, Object.assign({}, previo, datos, {
      actualizado_en: ahora,
      actualizado_por: usuarioActual ? (usuarioActual.email || "") : "local"
    }));
    mapa[id] = limpio;
    escribirMatrizLocal(mapa);

    await inicializar();
    if (db && usuarioActual) {
      const docRef = modFs.doc(db, `${RAIZ}/proveedores/${id}`);
      const copia = Object.assign({}, limpio);
      delete copia.id;
      await modFs.setDoc(docRef, copia, { merge: true });
    }
    return limpio;
  }

  async function cargarProveedoresDesdeWA(listaBase) {
    if (!Array.isArray(listaBase) || !listaBase.length) return { creados: 0, total: 0 };
    const { crudo: mapaTel } = leerMapaTel();
    const mapaLoc = leerMatrizLocal();
    let creados = 0;

    await inicializar();
    let existentesRemotos = {};
    if (db && usuarioActual) {
      try {
        const snap = await modFs.getDocs(modFs.collection(db, `${RAIZ}/proveedores`));
        snap.forEach(d => { existentesRemotos[d.id] = d.data(); });
      } catch (e) {}
    }

    for (const b of listaBase) {
      if (!b || !b.id) continue;
      const yaExiste = Boolean(existentesRemotos[b.id] || mapaLoc[b.id]);
      if (yaExiste) continue;
      const tel = (b.chat && mapaTel[b.chat]) ? mapaTel[b.chat] : (b.telefono || "");
      const docNuevo = normalizarProveedor(b.id, Object.assign({}, b, { telefono: tel }));
      mapaLoc[b.id] = docNuevo;
      creados++;
      if (db && usuarioActual) {
        const copia = Object.assign({}, docNuevo);
        delete copia.id;
        try { await modFs.setDoc(modFs.doc(db, `${RAIZ}/proveedores/${b.id}`), copia, { merge: true }); } catch (e) {}
      }
    }
    escribirMatrizLocal(mapaLoc);
    return { creados, total: Object.keys(Object.assign({}, mapaLoc, existentesRemotos)).length };
  }

  async function escucharMatriz(cb, alError) {
    const emitirLocal = () => {
      const m = leerMatrizLocal();
      const lista = Object.keys(m).map(id => normalizarProveedor(id, m[id]));
      if (typeof cb === "function") cb(lista, { fuente: "local" });
    };

    await inicializar();
    if (!db || !usuarioActual) {
      emitirLocal();
      return () => {};
    }

    const colRef = modFs.collection(db, `${RAIZ}/proveedores`);
    return modFs.onSnapshot(colRef, snap => {
      const mLoc = leerMatrizLocal();
      const remotos = {};
      snap.forEach(d => { remotos[d.id] = d.data(); });

      // Resolver conflictos por actualizado_en entre local y nube
      const todosIds = new Set([...Object.keys(mLoc), ...Object.keys(remotos)]);
      todosIds.forEach(id => {
        const loc = mLoc[id];
        const rem = remotos[id];
        const tLoc = loc ? msFecha(loc.actualizado_en) : -1;
        const tRem = rem ? msFecha(rem.actualizado_en) : -1;
        if (rem && tRem >= tLoc) {
          mLoc[id] = normalizarProveedor(id, rem);
        } else if (loc && tLoc > tRem) {
          const copia = Object.assign({}, normalizarProveedor(id, loc));
          delete copia.id;
          modFs.setDoc(modFs.doc(db, `${RAIZ}/proveedores/${id}`), copia, { merge: true }).catch(() => {});
        }
      });

      escribirMatrizLocal(mLoc);
      const lista = Object.keys(mLoc).map(id => normalizarProveedor(id, mLoc[id]));
      if (typeof cb === "function") cb(lista, { fuente: "nube" });
    }, err => {
      emitirLocal();
      if (typeof alError === "function") alError(err);
    });
  }

  /* Matriz en vivo de Gerencia: el motor (según programación) deja en la nube el resumen de AgroControl y los enlaces del
     Excel que se actualiza solo. Solo los correos autorizados pueden leerlos. cb({excel, resumen}) en cada cambio. */
  let unsubMatrizVivo = [];
  async function escucharMatrizEnVivo(cb) {
    await inicializar();
    unsubMatrizVivo.forEach(u => { try { u(); } catch (e) {} });
    unsubMatrizVivo = [];
    if (!db || !usuarioActual || typeof cb !== "function") return false;
    const actual = { excel: null, resumen: null };
    const oir = (ruta, clave) => modFs.onSnapshot(modFs.doc(db, ruta), snap => {
      actual[clave] = snap.exists() ? snap.data() : null;
      cb(Object.assign({}, actual));
    }, () => cb(Object.assign({}, actual, { error: true })));
    unsubMatrizVivo.push(oir(`${RAIZ}/ajustes/excel`, "excel"), oir(`${RAIZ}/agrocontrol/resumen`, "resumen"));
    return true;
  }

  /* Lectura completa de AgroControl desde Firestore (resumen + filas_N): permite consultar sin usuario Supabase. */
  async function leerAgrocontrol() {
    await inicializar();
    if (!db || !usuarioActual) return null;
    try {
      const resSnap = await modFs.getDoc(modFs.doc(db, `${RAIZ}/agrocontrol/resumen`));
      if (!resSnap.exists()) return null;
      const res = resSnap.data() || {};
      const cols = Array.isArray(res.columnas) && res.columnas.length ? res.columnas : COLS_51_AGRO;
      const nTrozos = Math.max(0, Number(res.trozos || 0));
      if (!nTrozos) return null;
      const snaps = await Promise.all(
        Array.from({ length: nTrozos }, (_, idx) => modFs.getDoc(modFs.doc(db, `${RAIZ}/agrocontrol/filas_${idx}`)))
      );
      const filas = [];
      snaps.forEach(s => {
        if (!s.exists()) return;
        const d = s.data() || {};
        let arr = [];
        try { arr = JSON.parse(d.json || "[]"); } catch (e) { arr = []; }
        if (!Array.isArray(arr)) return;
        arr.forEach(row => {
          if (!Array.isArray(row)) { if (row && typeof row === "object") filas.push(row); return; }
          const obj = {};
          for (let i = 0; i < cols.length; i++) {
            const v = row[i];
            if (v !== "" && v != null) obj[cols[i]] = v;
          }
          filas.push(obj);
        });
      });
      const marca = String(res.actualizado_en || res.corte || "");
      if (marca) registrarFrescura("agrocontrol", marca);
      return {
        generado: res.corte || res.actualizado_en || "",
        actualizado_en: res.actualizado_en || "",
        corte: res.corte || "",
        vivo: false,
        fuente: "firestore",
        usuario: (usuarioActual && usuarioActual.email) || "",
        filas
      };
    } catch (e) {
      return null;
    }
  }

  async function resumenFrescura() {
    const out = Object.assign({}, leerFrescuraLocal());
    await inicializar();
    if (!db || !usuarioActual) return out;
    try {
      const resSnap = await modFs.getDoc(modFs.doc(db, `${RAIZ}/agrocontrol/resumen`));
      if (resSnap.exists()) {
        const d = resSnap.data() || {};
        const iso = d.actualizado_en || d.corte;
        if (iso && msFecha(iso) >= msFecha(out.agrocontrol)) out.agrocontrol = iso;
      }
    } catch (e) {}
    const consultarMax = async (col, key, campos) => {
      try {
        const snap = await modFs.getDocs(modFs.collection(db, `${RAIZ}/${col}`));
        let maxIso = out[key] || "";
        snap.forEach(docu => {
          const d = docu.data() || {};
          for (const c of campos) {
            if (d[c] && msFecha(d[c]) > msFecha(maxIso)) { maxIso = String(d[c]); break; }
          }
        });
        if (maxIso) { out[key] = maxIso; registrarFrescura(key, maxIso); }
      } catch (e) {}
    };
    await Promise.all([
      consultarMax("recepciones", "recepciones", ["actualizado_en", "creado_en", "fecha"]),
      consultarMax("vehiculos", "vehiculos", ["actualizado_en", "creado_en", "fecha_actividad"])
    ]);
    return out;
  }

  /* ── Checklist diario: espacios/agrodavila/checklist/{linea} ─────────────── */
  function leerChecklistLocal() {
    try { return JSON.parse(localStorage.getItem(LS_CHECKLIST) || "{}"); } catch (e) { return {}; }
  }
  function escribirChecklistLocal(mapa) {
    try { localStorage.setItem(LS_CHECKLIST, JSON.stringify(mapa)); } catch (e) {}
  }

  function idLineaSegura(linea) {
    return encodeURIComponent(String(linea || "").trim()).replace(/\./g, "_");
  }

  async function guardarChecklist(linea, datosChk) {
    if (!linea) return;
    const ahora = (datosChk && datosChk.actualizado_en) || new Date().toISOString();
    const loc = leerChecklistLocal();
    loc[linea] = Object.assign({}, loc[linea] || {}, {
      linea: String(linea),
      hecho: !!(datosChk && datosChk.hecho),
      nota: String((datosChk && datosChk.nota) || "").trim(),
      etapa_marcada: String((datosChk && datosChk.etapa_marcada) || "").trim(),
      actualizado_en: ahora,
      actualizado_por: (usuarioActual && usuarioActual.email) || (datosChk && datosChk.actualizado_por) || "local"
    });
    escribirChecklistLocal(loc);

    await inicializar();
    if (!db || !usuarioActual) return;
    const docRef = modFs.doc(db, `${RAIZ}/checklist/${idLineaSegura(linea)}`);
    const carga = {
      linea: String(linea),
      hecho: loc[linea].hecho,
      nota: loc[linea].nota,
      etapa_marcada: loc[linea].etapa_marcada,
      actualizado_en: ahora,
      actualizado_por: usuarioActual.email || "local"
    };
    try { await modFs.setDoc(docRef, carga, { merge: true }); } catch (e) {}
  }

  let unsubChecklist = null;
  async function sincronizarChecklist(alActualizar, alError) {
    const emitirLocal = () => {
      const m = leerChecklistLocal();
      if (typeof alActualizar === "function") alActualizar(m, { fuente: "local" });
    };

    await inicializar();
    if (!db || !usuarioActual) {
      emitirLocal();
      return () => {};
    }

    if (unsubChecklist) { try { unsubChecklist(); } catch (e) {} }
    const colRef = modFs.collection(db, `${RAIZ}/checklist`);
    unsubChecklist = modFs.onSnapshot(colRef, snap => {
      const loc = leerChecklistLocal();
      const remotos = {};
      snap.forEach(d => {
        const data = d.data() || {};
        const lin = data.linea || d.id;
        remotos[lin] = data;
      });

      let huboCambio = false;
      const todasLineas = new Set([...Object.keys(loc), ...Object.keys(remotos)]);
      todasLineas.forEach(lin => {
        const l = loc[lin];
        const r = remotos[lin];
        const tLoc = l ? msFecha(l.actualizado_en) : -1;
        const tRem = r ? msFecha(r.actualizado_en) : -1;
        if (r && tRem >= tLoc) {
          loc[lin] = {
            linea: lin,
            hecho: !!r.hecho,
            nota: String(r.nota || ""),
            etapa_marcada: String(r.etapa_marcada || ""),
            actualizado_en: r.actualizado_en || new Date().toISOString(),
            actualizado_por: r.actualizado_por || ""
          };
          huboCambio = true;
        } else if (l && tLoc > tRem) {
          guardarChecklist(lin, l);
        }
      });
      escribirChecklistLocal(loc);
      if (typeof alActualizar === "function") alActualizar(loc, { fuente: "nube" });
    }, err => {
      emitirLocal();
      if (typeof alError === "function") alError(err);
    });
    return unsubChecklist;
  }

  /* ── Historial: espacios/agrodavila/checklist_historial/{fecha} ───────────── */
  function leerHistorialLocal(fecha) {
    try {
      const h = JSON.parse(localStorage.getItem(LS_HISTORIAL) || "{}");
      return h[fecha] || null;
    } catch (e) { return null; }
  }
  function escribirHistorialLocal(fecha, data) {
    try {
      const h = JSON.parse(localStorage.getItem(LS_HISTORIAL) || "{}");
      h[fecha] = Object.assign({}, h[fecha] || {}, data);
      localStorage.setItem(LS_HISTORIAL, JSON.stringify(h));
    } catch (e) {}
  }

  async function guardarHistorialDia(fecha, datosHist) {
    if (!fecha || !datosHist) return;
    const ahora = new Date().toISOString();
    const docData = Object.assign({}, datosHist, {
      fecha,
      actualizado_en: ahora,
      actualizado_por: (usuarioActual && usuarioActual.email) || "local"
    });
    escribirHistorialLocal(fecha, docData);

    await inicializar();
    if (!db || !usuarioActual) return;
    const docRef = modFs.doc(db, `${RAIZ}/checklist_historial/${fecha}`);
    try { await modFs.setDoc(docRef, docData, { merge: true }); } catch (e) {}
  }

  async function obtenerHistorialDia(fecha) {
    const loc = leerHistorialLocal(fecha);
    await inicializar();
    if (!db || !usuarioActual) return loc;
    try {
      const docRef = modFs.doc(db, `${RAIZ}/checklist_historial/${fecha}`);
      const snap = await modFs.getDoc(docRef);
      if (snap.exists()) {
        const rem = snap.data();
        escribirHistorialLocal(fecha, rem);
        return rem;
      }
    } catch (e) {}
    return loc;
  }

  async function archivarMarcaEnHistorial(linea, fecha, datosAvance) {
    const hist = (await obtenerHistorialDia(fecha)) || { fecha, lineas: {}, cotizadas: 0, oc: 0, entregas: 0 };
    if (!hist.lineas) hist.lineas = {};
    hist.lineas[linea] = Object.assign({}, datosAvance, { linea, cerrado_en: new Date().toISOString() });
    let cots = 0, ocs = 0, ents = 0;
    Object.values(hist.lineas).forEach(item => {
      if (item.tipo_avance === "cotizada" || item.etapa_anterior === "Por cotizar") cots++;
      if (item.tipo_avance === "oc" || item.etapa_anterior === "Por generar o subir la OC") ocs++;
      if (item.tipo_avance === "entrega" || item.etapa_anterior === "Por entregar") ents++;
    });
    hist.cotizadas = cots;
    hist.oc = ocs;
    hist.entregas = ents;
    hist.total_avanzadas = Object.keys(hist.lineas).length;
    await guardarHistorialDia(fecha, hist);

    const loc = leerChecklistLocal();
    if (loc[linea]) {
      delete loc[linea];
      escribirChecklistLocal(loc);
    }
    await inicializar();
    if (db && usuarioActual) {
      try {
        await modFs.deleteDoc(modFs.doc(db, `${RAIZ}/checklist/${idLineaSegura(linea)}`));
      } catch (e) {}
    }
  }

  /* ── Bandeja y conversaciones: espacios/agrodavila/conversaciones y bandeja ─ */
  let unsubConversaciones = null;
  async function escucharConversaciones(cb, alError) {
    await inicializar();
    if (!db || !usuarioActual || typeof cb !== "function") {
      if (typeof cb === "function") cb([]);
      return () => {};
    }
    if (unsubConversaciones) { try { unsubConversaciones(); } catch (e) {} }
    const colRef = modFs.collection(db, `${RAIZ}/conversaciones`);
    unsubConversaciones = modFs.onSnapshot(colRef, snap => {
      const lista = [];
      snap.forEach(d => {
        lista.push(Object.assign({ id: d.id }, d.data()));
      });
      cb(lista);
    }, err => {
      if (typeof alError === "function") alError(err);
    });
    return unsubConversaciones;
  }

  async function marcarConversacion(chatSeguro, cambio) {
    if (!chatSeguro || !cambio) return false;
    await inicializar();
    if (!db || !usuarioActual) return false;
    const docRef = modFs.doc(db, `${RAIZ}/conversaciones/${chatSeguro}`);
    const ahora = new Date().toISOString();
    const datos = Object.assign({}, cambio, {
      actualizado_en: ahora,
      actualizado_por: (usuarioActual && usuarioActual.email) || "local"
    });
    try {
      await modFs.setDoc(docRef, datos, { merge: true });
      return true;
    } catch (e) {
      return false;
    }
  }

  let unsubBandeja = null;
  async function escucharBandeja(cb, alError) {
    await inicializar();
    if (!db || !usuarioActual || typeof cb !== "function") {
      if (typeof cb === "function") cb([]);
      return () => {};
    }
    if (unsubBandeja) { try { unsubBandeja(); } catch (e) {} }
    const colRef = modFs.collection(db, `${RAIZ}/bandeja`);
    unsubBandeja = modFs.onSnapshot(colRef, snap => {
      const lista = [];
      snap.forEach(d => {
        lista.push(Object.assign({ id: d.id }, d.data()));
      });
      cb(lista);
    }, err => {
      if (typeof alError === "function") alError(err);
    });
    return unsubBandeja;
  }

  async function marcarBorradorBandeja(numeroReq, borradorId, estado, textoFinal) {
    if (!numeroReq || !borradorId) return false;
    await inicializar();
    if (!db || !usuarioActual) return false;
    const docRef = modFs.doc(db, `${RAIZ}/bandeja/${numeroReq}`);
    try {
      const snap = await modFs.getDoc(docRef);
      if (!snap.exists()) return false;
      const data = snap.data() || {};
      const borradores = (data.borradores || []).map(b => {
        if (String(b.id) === String(borradorId)) {
          return Object.assign({}, b, {
            estado: estado,
            texto: textoFinal || b.texto,
            enviado_en: estado === "enviado" ? new Date().toISOString() : b.enviado_en,
            actualizado_en: new Date().toISOString()
          });
        }
        return b;
      });
      await modFs.setDoc(docRef, { borradores, actualizado_en: new Date().toISOString() }, { merge: true });
      return true;
    } catch (e) {
      return false;
    }
  }

  const _unsubsErp = {};
  async function _escucharColeccion(clave, cb, alError) {
    await inicializar();
    if (!db || !usuarioActual || typeof cb !== "function") {
      if (typeof cb === "function") cb([]);
      return () => {};
    }
    if (_unsubsErp[clave]) { try { _unsubsErp[clave](); } catch (e) {} }
    const colRef = modFs.collection(db, `${RAIZ}/${clave}`);
    _unsubsErp[clave] = modFs.onSnapshot(colRef, snap => {
      const lista = [];
      let maxIso = "";
      snap.forEach(d => {
        const dato = d.data();
        lista.push(Object.assign({ id: d.id }, dato));
        const iso = dato && (dato.actualizado_en || dato.creado_en || dato.fecha_actividad || dato.fecha);
        if (iso && msFecha(iso) > msFecha(maxIso)) maxIso = String(iso);
      });
      if ((clave === "recepciones" || clave === "vehiculos") && maxIso) {
        registrarFrescura(clave, maxIso);
      }
      cb(lista);
    }, err => {
      if (typeof alError === "function") alError(err);
    });
    return _unsubsErp[clave];
  }

  const escucharRecepciones = (cb, alError) => _escucharColeccion("recepciones", cb, alError);
  const escucharMantenimientos = (cb, alError) => _escucharColeccion("mantenimientos", cb, alError);
  const escucharActivos = (cb, alError) => _escucharColeccion("activos", cb, alError);
  // Los viajes repetidos quedan marcados «duplicado» (no se borran): la app no los muestra ni los suma.
  const escucharVehiculos = (cb, alError) => _escucharColeccion(
    "vehiculos",
    lista => cb((lista || []).filter(v => v && v.estado !== "duplicado")),
    alError
  );

  async function conciliarRecepcion(recepcionId, asignacion) {
    if (!recepcionId || !asignacion) return false;
    await inicializar();
    if (!db || !usuarioActual) return false;
    const docRef = modFs.doc(db, `${RAIZ}/recepciones/${recepcionId}`);
    const ahora = new Date().toISOString();
    const datos = {
      estado_conciliacion: "conciliada_manual",
      confianza: "alta",
      metodo_match: "manual_bandeja",
      numero_oc: String(asignacion.numero_oc || ""),
      oc_codigo: String(asignacion.oc_codigo || ""),
      pedido: String(asignacion.pedido || ""),
      linea: String(asignacion.linea || ""),
      proveedor: String(asignacion.proveedor || ""),
      f_entrega_agrocontrol: String(asignacion.f_entrega_agrocontrol || ""),
      notas: String(asignacion.notas || ""),
      actualizado_en: ahora,
      actualizado_por: (usuarioActual && usuarioActual.email) || "local"
    };
    if (asignacion.finca) datos.finca = String(asignacion.finca);
    if (asignacion.f_entrega_agrocontrol) datos.fecha = String(asignacion.f_entrega_agrocontrol).slice(0, 10);
    try {
      await modFs.setDoc(docRef, datos, { merge: true });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function descartarRecepcion(recepcionId, motivo) {
    if (!recepcionId) return false;
    await inicializar();
    if (!db || !usuarioActual) return false;
    const docRef = modFs.doc(db, `${RAIZ}/recepciones/${recepcionId}`);
    try {
      await modFs.setDoc(docRef, {
        estado_conciliacion: "descartada",
        notas: String(motivo || "Descartado desde Bandeja"),
        actualizado_en: new Date().toISOString(),
        actualizado_por: (usuarioActual && usuarioActual.email) || "local"
      }, { merge: true });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function guardarMantenimiento(reg) {
    if (!reg || !reg.activo || !reg.finca) return { ok: false, error: "Faltan activo o finca." };
    await inicializar();
    if (!db || !usuarioActual) return { ok: false, error: "Sin sesión de Google." };
    const id = String(reg.id || ("mnt_app_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6)));
    const ahora = new Date().toISOString();
    const docRef = modFs.doc(db, `${RAIZ}/mantenimientos/${id}`);
    const datos = {
      id,
      fecha_reporte: String(reg.fecha_reporte || new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10)),  // día de Ecuador (UTC-5), no de UTC
      activo: String(reg.activo).trim(),
      codigo_activo: String(reg.codigo_activo || "").trim(),
      finca: String(reg.finca).trim(),
      tipo: reg.tipo === "Preventivo" ? "Preventivo" : "Correctivo",
      descripcion: String(reg.descripcion || "").trim(),
      prioridad: ["Alta", "Media", "Baja"].includes(reg.prioridad) ? reg.prioridad : "Media",
      responsable: String(reg.responsable || (usuarioActual && usuarioActual.email) || "Campo").trim(),
      fecha_programada: String(reg.fecha_programada || "").trim(),
      hora_programada: String(reg.hora_programada || "").trim(),
      fecha_ejecucion: String(reg.fecha_ejecucion || "").trim(),
      costo: Number(reg.costo || 0) || 0,
      estado: ["Pendiente", "Programado", "En ejecución", "Ejecutado", "Cancelado"].includes(reg.estado) ? reg.estado : "Pendiente",
      proveedor: String(reg.proveedor || "").trim(),
      observaciones: String(reg.observaciones || "").trim(),
      fuente: String(reg.fuente || "manual_app"),
      placa_vehiculo: String(reg.placa_vehiculo || "").trim(),
      creado_en: String(reg.creado_en || ahora),
      actualizado_en: ahora,
      actualizado_por: (usuarioActual && usuarioActual.email) || "local"
    };
    try {
      await modFs.setDoc(docRef, datos, { merge: true });
      return { ok: true, id, datos };
    } catch (e) {
      return { ok: false, error: e.message || String(e) };
    }
  }

  /* ── Seguimiento manual de líneas: espacios/agrodavila/seguimiento/{linea} ── */
  function leerSeguimientoLocal() {
    try { return JSON.parse(localStorage.getItem(LS_SEGUIMIENTO) || "{}"); } catch (e) { return {}; }
  }

  function escribirSeguimientoLocal(mapa) {
    try { localStorage.setItem(LS_SEGUIMIENTO, JSON.stringify(mapa || {})); } catch (e) {}
  }

  async function escucharSeguimiento(alCambiar, alError) {
    if (typeof alCambiar === "function") alCambiar(leerSeguimientoLocal());
    await inicializar();
    if (!db || !usuarioActual) return () => {};
    if (unsubSeguimiento) { try { unsubSeguimiento(); } catch (e) {} unsubSeguimiento = null; }
    const colRef = modFs.collection(db, `${RAIZ}/seguimiento`);
    unsubSeguimiento = modFs.onSnapshot(
      colRef,
      snap => {
        const mapa = {};
        snap.forEach(d => { mapa[d.id] = Object.assign({ linea: d.id }, d.data() || {}); });
        escribirSeguimientoLocal(mapa);
        if (typeof alCambiar === "function") alCambiar(mapa);
      },
      err => { if (typeof alError === "function") alError(err); }
    );
    return unsubSeguimiento;
  }

  async function guardarSeguimiento(linea, datos) {
    return guardarSeguimientoLote([linea], datos);
  }

  async function guardarSeguimientoLote(lineas, datos) {
    const lista = Array.from(new Set((Array.isArray(lineas) ? lineas : [lineas]).map(x => String(x || "").trim()).filter(Boolean)));
    if (!lista.length) throw new Error("No se indicó ninguna línea para guardar.");
    const estadoSeg = String((datos && datos.estado) || "").trim();
    if (!estadoSeg) throw new Error("Seleccione un estado válido.");
    const nota = String((datos && datos.nota) || "").trim().slice(0, 300);
    const ahora = new Date().toISOString();

    await inicializar();
    const correo = usuarioActual && usuarioActual.email ? String(usuarioActual.email) : "local";
    const mapa = leerSeguimientoLocal();
    const carga = {
      estado: estadoSeg,
      nota,
      por: correo,
      actualizado_en: ahora
    };
    // «Cotización única» (un solo proveedor posible): antes se perdía aquí y la línea seguía en «Falta cotizar».
    if (datos && datos.cotizacion_unica === true) {
      carga.cotizacion_unica = true;
      carga.motivo_cotizacion_unica = String(datos.motivo_cotizacion_unica || "").trim().slice(0, 300);
    }
    lista.forEach(lin => { mapa[lin] = Object.assign({}, carga); });
    escribirSeguimientoLocal(mapa);

    if (!db || !usuarioActual) {
      return { ok: true, local: true, cantidad: lista.length, datos: carga };
    }
    if (typeof modFs.writeBatch === "function" && lista.length > 1) {
      for (let i = 0; i < lista.length; i += 400) {
        const lote = lista.slice(i, i + 400);
        const batch = modFs.writeBatch(db);
        lote.forEach(lin => {
          batch.set(modFs.doc(db, `${RAIZ}/seguimiento/${lin}`), carga);
        });
        await batch.commit();
      }
    } else {
      await Promise.all(lista.map(lin => modFs.setDoc(modFs.doc(db, `${RAIZ}/seguimiento/${lin}`), carga)));
    }
    return { ok: true, local: false, cantidad: lista.length, datos: carga };
  }

  /* ── Cotizar (15/11/2026): catálogo de proveedores, estado por línea y solicitudes aprobadas ── */
  async function _leerDocJson(ruta) {
    await inicializar();
    if (!db || !usuarioActual) return null;
    try {
      const s = await modFs.getDoc(modFs.doc(db, `${RAIZ}/${ruta}`));
      if (!s.exists()) return null;
      return JSON.parse((s.data() || {}).json || "null");
    } catch (e) { return null; }
  }
  /* La base se lee de Firestore (la más fresca). Si no hay cuenta de Google conectada o falla, se usa la que viaja
     cifrada con la app: así el buscador de proveedores y de productos funciona siempre que se haya puesto la clave de datos. */
  async function _deLaApp(campo) {
    try { const c = window.ComprasApp && ComprasApp.datosCatalogo ? await ComprasApp.datosCatalogo() : null; return c && c[campo] && c[campo].length ? c[campo] : null; }
    catch (e) { return null; }
  }
  async function leerCatalogoProveedores() { const l = await _leerDocJson("agrocontrol/catalogo_proveedores"); return l && l.length ? l : _deLaApp("proveedores"); }
  async function leerCatalogoProductos() { const l = await _leerDocJson("agrocontrol/catalogo_productos"); return l && l.length ? l : _deLaApp("productos"); }   // [nombre, categoría, unidad, ingrediente]
  /* Evaluación de proveedores (16/11/2026): el veredicto y la nota de Wilo por proveedor. */
  async function leerEvaluacionesProveedores() {
    await inicializar();
    if (!db || !usuarioActual) return {};
    const snap = await modFs.getDocs(modFs.collection(db, `${RAIZ}/evaluacion_proveedores`));
    const mapa = {};
    snap.forEach((d) => { mapa[d.id] = d.data(); });
    return mapa;
  }
  /* Comparativos automáticos de proformas recibidas por WhatsApp (28/11/2026): solo lectura. */
  async function leerComparativosRecibidos() {
    await inicializar();
    if (!db || !usuarioActual) return [];
    const snap = await modFs.getDocs(modFs.collection(db, `${RAIZ}/comparativos_recibidos`));
    const lista = [];
    snap.forEach((d) => { lista.push(Object.assign({ id: d.id }, d.data() || {})); });
    return lista.sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")) || String(a.tipo || "").localeCompare(String(b.tipo || "")));
  }
  async function leerPendientesChat() {
    await inicializar();
    if (!db || !usuarioActual) return [];
    const snap = await modFs.getDocs(modFs.collection(db, `${RAIZ}/pendientes_chat`));
    const lista = [];
    snap.forEach((d) => { lista.push(Object.assign({ id: d.id }, d.data() || {})); });
    return lista.sort((a, b) => Number(b.dias_espera || 0) - Number(a.dias_espera || 0) || String(a.chat || "").localeCompare(String(b.chat || "")));
  }
  async function guardarEvaluacionProveedor(id, datos) {
    await asegurarConexion();
    if (!db || !usuarioActual) throw new Error("Conecta tu cuenta de Google para guardar.");
    const limpio = { nombre: String(datos.nombre || "").slice(0, 160), veredicto: ["recomendado", "normal", "en_observacion", "no_usar"].includes(datos.veredicto) ? datos.veredicto : "",
      nota: String(datos.nota || "").slice(0, 300), actualizado_en: new Date().toISOString(), actualizado_por: String(usuarioActual.email || "").toLowerCase() };
    await modFs.setDoc(modFs.doc(db, `${RAIZ}/evaluacion_proveedores/${id}`), limpio);
    try { registrarDecision("proveedor_veredicto", { proveedor: limpio.nombre, veredicto: limpio.veredicto, nota: limpio.nota }); } catch (e) {}
    return limpio;
  }
  const leerMapaSicop = () => _leerDocJson("agrocontrol/sicop_mapa");   // proveedor de AgroControl → nombre y RUC en SICOP
  const leerCotizacionesPorLinea = () => _leerDocJson("agrocontrol/cotizaciones");

  async function escucharCotizar(cb, alError) {
    return _escucharColeccion("cotizar", (lista) => {
      const mapa = {};
      (lista || []).forEach((x) => { mapa[x.id] = x; });
      cb(mapa);
    }, alError);
  }

  async function guardarCotizar(lineas, datos) {
    await inicializar();
    if (!db || !usuarioActual) throw new Error("Falta conectar tu cuenta de Google en este equipo (es una sola vez). Toca el botón otra vez y elige tu cuenta.");
    const correo = String(usuarioActual.email || "");
    const ahora = new Date().toISOString();
    const lista = Array.from(new Set((Array.isArray(lineas) ? lineas : [lineas]).map((x) => String(x || "").trim()).filter(Boolean)));
    await Promise.all(lista.map((lin) => modFs.setDoc(
      modFs.doc(db, `${RAIZ}/cotizar/${lin}`),
      Object.assign({}, datos, { actualizado_por: correo, actualizado_en: ahora }),
      { merge: true }
    )));
    return lista.length;
  }

  async function crearSolicitudCotizacion(datos) {
    await inicializar();
    if (!db || !usuarioActual) throw new Error("Falta conectar tu cuenta de Google en este equipo (es una sola vez). Toca el botón otra vez y elige tu cuenta.");
    const correo = String(usuarioActual.email || "").toLowerCase();
    const id = `sol_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const carga = Object.assign({}, datos, { estado: "aprobada", aprobada_por: correo, aprobada_en: new Date().toISOString() });
    await modFs.setDoc(modFs.doc(db, `${RAIZ}/solicitudes_cotizacion/${id}`), carga);
    return id;
  }

  async function marcarSolicitudCotizacion(id, cambio) {
    await inicializar();
    if (!db || !usuarioActual) throw new Error("Inicia sesión.");
    await modFs.updateDoc(modFs.doc(db, `${RAIZ}/solicitudes_cotizacion/${id}`), cambio);
  }

  /** Cancela una solicitud SOLO si la PC todavía no la tomó (sigue «aprobada»). Devuelve true si se canceló.
   *  Si ya está «enviando» o «enviada», no se toca: deshacer en ese punto haría pedir dos veces al proveedor. */
  async function cancelarSolicitudCotizacion(id) {
    await inicializar();
    if (!db || !usuarioActual) throw new Error("Inicia sesión.");
    const ref = modFs.doc(db, `${RAIZ}/solicitudes_cotizacion/${id}`);
    return modFs.runTransaction(db, async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists() || (s.data() || {}).estado !== "aprobada") return false;
      tx.update(ref, { estado: "cancelada", cancelada_en: new Date().toISOString() });
      return true;
    });
  }

  const escucharSolicitudesCotizacion = (cb, alError) => _escucharColeccion("solicitudes_cotizacion", cb, alError);

  /* ── Bitácora de decisiones (16/11/2026) ──
     Cada acción manual (aprobar, corregir, descartar, cambiar proveedor…) queda escrita con lo que el agente
     propuso y lo que la persona decidió. De ahí aprende el agente. Nunca frena la acción: si no hay red, la
     decisión espera en este equipo y se sube en el siguiente intento. Solo se agrega; no se edita ni se borra. */
  const LS_DEC = "agd_decisiones_pend";
  function _decPendientes() { try { return JSON.parse(localStorage.getItem(LS_DEC) || "[]"); } catch (e) { return []; } }
  function _decGuardar(l) { try { localStorage.setItem(LS_DEC, JSON.stringify(l.slice(-200))); } catch (e) {} }
  async function _decSubir() {
    await inicializar();
    if (!db || !usuarioActual) return;
    const correo = String(usuarioActual.email || "").toLowerCase();
    let cola = _decPendientes();
    while (cola.length) {
      const d = cola[0];
      try { await modFs.setDoc(modFs.doc(db, `${RAIZ}/decisiones/${d.id}`), Object.assign({}, d.datos, { por: correo })); }
      catch (e) { if (e && e.code === "permission-denied") { cola.shift(); _decGuardar(cola); continue; } break; }   // sin red: se reintenta luego
      cola.shift(); _decGuardar(cola);
    }
  }
  /** Para enviar, aprobar o guardar en la nube hace falta la cuenta de Google (el usuario de AgroControl solo lee).
   *  Si no está conectada, abre la ventana de Google EN EL MISMO CLIC y sigue. Debe llamarse al inicio de la acción,
   *  antes de cualquier espera, para que el navegador no bloquee la ventana. Devuelve true si quedó conectada. */
  async function asegurarConexion() {
    await inicializar();
    if (db && usuarioActual && accesoNube !== false) return true;
    await conectar();            // lanza un error en español si se cierra la ventana o el correo no está autorizado
    return !!(db && usuarioActual);
  }
  const estaConectada = () => !!(db && usuarioActual);

  function registrarDecision(tipo, datos) {
    try {
      const limpio = JSON.parse(JSON.stringify(datos || {}, (k, v) => (typeof v === "string" && v.length > 600 ? v.slice(0, 600) + "…" : v)));
      const doc = Object.assign({}, limpio, { tipo: String(tipo).slice(0, 60), en: new Date().toISOString() });
      Object.keys(doc).slice(18).forEach((k) => { if (!["tipo", "en"].includes(k)) delete doc[k]; });   // tope de campos de la regla
      const cola = _decPendientes();
      cola.push({ id: `dec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, datos: doc });
      _decGuardar(cola);
      _decSubir().catch(() => {});
    } catch (e) { /* registrar nunca rompe la acción */ }
  }
  const leerEstadoAgente = () => _leerDocJson("agrocontrol/agente_estado");

  /* ── Subir a AgroControl (15/11/2026): cargas por ítem que arma la PC y Wilo revisa ── */
  const escucharCargas = (cb, alError) => _escucharColeccion("cargas_agrocontrol", cb, alError);
  const _cacheArchivos = {};
  async function leerArchivoCarga(id) {
    if (_cacheArchivos[id]) return _cacheArchivos[id];
    await inicializar();
    if (!db || !usuarioActual) return null;
    const s = await modFs.getDoc(modFs.doc(db, `${RAIZ}/cargas_archivos/${id}`));
    if (!s.exists()) return null;
    const d = s.data() || {};
    _cacheArchivos[id] = d.b64 ? { nombre: d.nombre || "", mime: d.mime || "", url: `data:${d.mime};base64,${d.b64}` } : null;
    return _cacheArchivos[id];
  }
  async function actualizarCarga(id, cambios) {
    await inicializar();
    if (!db || !usuarioActual) throw new Error("Falta conectar tu cuenta de Google en este equipo (es una sola vez). Toca el botón otra vez y elige tu cuenta.");
    await modFs.updateDoc(modFs.doc(db, `${RAIZ}/cargas_agrocontrol/${id}`),
      Object.assign({}, cambios, { revisado_por: String(usuarioActual.email || ""), revisado_en: new Date().toISOString() }));
  }
  /* Elimina de la nube SOLO las cargas descartadas que Wilo marcó (18/11/2026). Cada una deja su constancia en
     cargas_eliminadas (el agente de la PC la consulta y no la vuelve a crear). La proforma se borra solo si ya
     ninguna otra tarjeta la usa. Devuelve { eliminadas, omitidas, proformas }. */
  async function eliminarCargasDescartadas(ids) {
    await inicializar();
    if (!db || !usuarioActual) throw new Error("Falta conectar tu cuenta de Google en este equipo (es una sola vez). Toca el botón otra vez y elige tu cuenta.");
    const correo = String(usuarioActual.email || "").toLowerCase().trim();
    const ahora = new Date().toISOString();
    const eliminadas = [], omitidas = [], archivos = new Set();
    for (const id of [...new Set(ids || [])]) {
      const ref = modFs.doc(db, `${RAIZ}/cargas_agrocontrol/${id}`);
      const s = await modFs.getDoc(ref);
      if (!s.exists()) continue;
      const d = s.data() || {};
      if (d.estado !== "descartada") { omitidas.push(id); continue; }   // cambió de estado mientras tanto: no se toca
      const lote = modFs.writeBatch(db);
      lote.set(modFs.doc(db, `${RAIZ}/cargas_eliminadas/${id}`), {
        linea: String(d.linea || ""), pedido: String(d.pedido || ""), producto: String(d.producto_agrocontrol || "").slice(0, 300),
        proveedor: String(d.proveedor_agrocontrol || d.proveedor_proforma || "").slice(0, 200),
        motivo_descarte: String(d.motivo_descarte || d.nota_agente || "").slice(0, 300),
        archivo_id: String(d.archivo_id || ""), eliminado_por: correo, eliminado_en: ahora
      });
      lote.delete(ref);
      await lote.commit();
      eliminadas.push(id);
      if (d.archivo_id) archivos.add(String(d.archivo_id));
    }
    let proformas = 0;
    for (const aid of archivos) {
      const q = modFs.query(modFs.collection(db, `${RAIZ}/cargas_agrocontrol`), modFs.where("archivo_id", "==", aid), modFs.limit(1));
      if (!(await modFs.getDocs(q)).empty) continue;   // otra tarjeta todavía usa esta proforma
      await modFs.deleteDoc(modFs.doc(db, `${RAIZ}/cargas_archivos/${aid}`));
      await modFs.deleteDoc(modFs.doc(db, `${RAIZ}/cargas_archivos/${aid}_pdf`));
      delete _cacheArchivos[aid]; delete _cacheArchivos[aid + "_pdf"];
      proformas += 1;
    }
    return { eliminadas, omitidas, proformas };
  }

  /* ── Mi gestión (solo correo principal de Wilo o lista config/acceso.gestion) ── */
  async function puedeVerGestion() {
    await inicializar();
    if (!db || !usuarioActual || !usuarioActual.email) return false;
    const correo = String(usuarioActual.email).toLowerCase().trim();
    try {
      const snap = await modFs.getDoc(modFs.doc(db, "config/acceso"));
      if (!snap.exists()) return false;
      const d = snap.data() || {};
      if (Array.isArray(d.gestion) && d.gestion.length > 0) {
        return d.gestion.some(c => String(c || "").toLowerCase().trim() === correo);
      }
      if (Array.isArray(d.correos) && d.correos.length > 0) {
        return String(d.correos[0] || "").toLowerCase().trim() === correo;
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  async function leerGestion() {
    await inicializar();
    if (!db || !usuarioActual) throw new Error("Inicie sesión para consultar sus indicadores de gestión.");
    const colGestion = modFs.collection(db, `${RAIZ}/gestion`);
    const colProvs = modFs.collection(db, `${RAIZ}/gestion/proveedores/lista`);
    const [snapGest, snapProvs] = await Promise.all([modFs.getDocs(colGestion), modFs.getDocs(colProvs)]);
    let resumen = null;
    const meses = [];
    snapGest.forEach(d => {
      const data = Object.assign({ id: d.id }, d.data() || {});
      if (d.id === "resumen") resumen = data;
      else if (d.id.startsWith("mes_")) meses.push(data);
    });
    meses.sort((a, b) => String(a.mes || a.id).localeCompare(String(b.mes || b.id)));
    const proveedores = [];
    snapProvs.forEach(d => {
      proveedores.push(Object.assign({ id: d.id }, d.data() || {}));
    });
    return { resumen, meses, proveedores };
  }

  window.AgdNube = {
    escucharCargas,
    leerArchivoCarga,
    actualizarCarga,
    eliminarCargasDescartadas,
    leerCatalogoProveedores,
    leerCotizacionesPorLinea,
    escucharCotizar,
    guardarCotizar,
    crearSolicitudCotizacion,
    marcarSolicitudCotizacion,
    escucharSolicitudesCotizacion,
    cancelarSolicitudCotizacion,
    registrarDecision,
    leerEstadoAgente,
    leerMapaSicop,
    leerEvaluacionesProveedores,
    leerComparativosRecibidos,
    leerPendientesChat,
    guardarEvaluacionProveedor,
    leerCatalogoProductos,
    asegurarConexion,
    estaConectada,
    escucharSeguimiento,
    guardarSeguimiento,
    guardarSeguimientoLote,
    leerSeguimientoLocal,
    puedeVerGestion,
    leerGestion,
    escucharConversaciones,
    marcarConversacion,
    escucharBandeja,
    marcarBorradorBandeja,
    escucharRecepciones,
    conciliarRecepcion,
    descartarRecepcion,
    escucharMantenimientos,
    guardarMantenimiento,
    escucharActivos,
    escucharVehiculos,
    escucharMatrizEnVivo,
    leerAgrocontrol,
    resumenFrescura,
    registrarFrescura,
    limpiarClavesLocales,
    inicializar,
    conectar,
    desconectar,
    estado,
    alCambiarEstado,
    guardarBorrador,
    sincronizarBorradores,
    guardarTelefono,
    sincronizarTelefonos,
    guardarAjustes,
    sincronizarAjustes,
    guardarProveedorMatriz,
    cargarProveedoresDesdeWA,
    escucharMatriz,
    normalizarProveedor,
    chatIdSeguro,
    leerChecklistLocal,
    guardarChecklist,
    sincronizarChecklist,
    guardarHistorialDia,
    obtenerHistorialDia,
    archivarMarcaEnHistorial
  };
})();
