/* Cotizar todo lo pendiente — solicitudes consolidadas por grupo de envío y zona.
 * La fuente única de familias y grupos es app_movil/familias.py (expuesta en window.AgdFamilias).
 */
(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const COSTA = ["puerto cayo", "el carmen"];
  const ORDEN_FINCAS = ["Eliana", "Otoburo", "Coñaqui", "Andrés López", "Puerto Cayo", "El Carmen"];
  const LIMPIA_NOMBRE = [[/\s+FINCA\s*$/i, ""]];
  const ORDEN_NIVEL = { fuerte: 0, si: 1, dicho: 2, web: 3 };

  function plano(t) {
    return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  }

  function zona(finca) {
    const p = plano(finca).toLowerCase();
    return COSTA.some((c) => p.includes(c)) ? "Costa" : "Sierra";
  }

  function familiaDe(categoria, producto) {
    return window.AgdFamilias ? window.AgdFamilias.familiaDe(producto, categoria) : "";
  }

  function num(x) {
    const v = Number(x || 0);
    if (Number.isInteger(v)) return v.toLocaleString("es-EC").replace(/,/g, ".");
    return v.toFixed(2).replace(".", ",");
  }

  function sinClasificarDe(filas, conCotizacion, cots) {
    const vistos = new Set();
    for (const f of filas || []) {
      if ((f.estado || "") !== "aprobado_campo") continue;
      const lin = String(f.linea || f["Línea"] || "");
      const nCot = Number(f.n_cot || 0) || ((cots && cots[lin]) ? cots[lin].length : 0);
      if (!conCotizacion && nCot > 0) continue;
      const prod = String(f.producto || "");
      const fam = window.AgdFamilias ? window.AgdFamilias.familiaDe(prod, String(f.categoria || "")) : "";
      if (fam === "sin_clasificar" && prod.trim()) vistos.add(prod.trim());
    }
    return Array.from(vistos);
  }

  function agrupar(filas, conCotizacion, cots) {
    const Agd = window.AgdFamilias;
    const omitir = new Set((Agd && Agd.NO_SE_COTIZA_POR_LISTA) || ["servicios", "sin_clasificar"]);
    const grupos = new Map();
    for (const f of filas || []) {
      const est = f.estado || "";
      if (est !== "aprobado_campo") continue;
      const lin = String(f.linea || f["Línea"] || "");
      const nCot = Number(f.n_cot || 0) || ((cots && cots[lin]) ? cots[lin].length : 0);
      if (!conCotizacion && nCot > 0) continue;
      const prod = String(f.producto || "");
      const cat = String(f.categoria || "");
      const fam = Agd ? Agd.familiaDe(prod, cat) : "";
      if (!fam || omitir.has(fam)) continue;
      const grupo = Agd ? Agd.grupoDe(fam) : fam;
      if (!grupo) continue;
      const zon = zona(f.finca || "");
      const clave = `${grupo}|||${zon}`;
      if (!grupos.has(clave)) grupos.set(clave, { familia: grupo, zona: zon, itemsMap: new Map() });
      const g = grupos.get(clave);
      const unid = String(f.unidad || "").trim().toUpperCase();
      const k = `${plano(prod)}|${plano(unid)}`;
      if (!g.itemsMap.has(k)) {
        let nombre = prod.trim();
        for (const [pat, cam] of LIMPIA_NOMBRE) nombre = nombre.replace(pat, cam);
        g.itemsMap.set(k, { producto: nombre, unidad: unid, familia: fam, total: 0, fincas: {}, lineas: [] });
      }
      const it = g.itemsMap.get(k);
      const cant = Number(f.cantidad || 0);
      it.total += cant;
      const fn = String(f.finca || "");
      it.fincas[fn] = (it.fincas[fn] || 0) + cant;
      it.lineas.push(lin);
    }
    const lista = [];
    const ordenGrupos = ((Agd && Agd.GRUPOS) || []).map((g) => g[0]);   // GRUPOS viene como [nombre, familias]
    const gruposOrdenados = Array.from(grupos.values()).sort((a, b) => {
      const ia = ordenGrupos.indexOf(a.familia);
      const ib = ordenGrupos.indexOf(b.familia);
      const da = (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      if (da !== 0) return da;
      if (a.zona === b.zona) return 0;
      return a.zona === "Sierra" ? -1 : 1;
    });
    for (const g of gruposOrdenados) {
      const todos = Array.from(g.itemsMap.values()).sort((a, b) => a.familia.localeCompare(b.familia) || a.producto.localeCompare(b.producto));
      const fincas = Array.from(new Set(todos.flatMap((i) => Object.keys(i.fincas)))).sort(
        (a, b) => (ORDEN_FINCAS.includes(a) ? ORDEN_FINCAS.indexOf(a) : 99) - (ORDEN_FINCAS.includes(b) ? ORDEN_FINCAS.indexOf(b) : 99)
      );
      const totalPartes = Math.max(1, Math.ceil(todos.length / 60));
      for (let p = 0; p < totalPartes; p++) {
        lista.push({
          id: `${g.familia}__${g.zona}__${p + 1}`,
          familia: g.familia,
          zona: g.zona,
          parte: totalPartes > 1 ? `parte ${p + 1}/${totalPartes}` : "",
          items: todos.slice(p * 60, (p + 1) * 60),
          fincas
        });
      }
    }
    return lista;
  }

  function saludoEcuador() {
    const h = Number(new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", hour: "numeric", hour12: false }).format(new Date()));
    if (h < 12) return "Buenos días";
    if (h < 19) return "Buenas tardes";
    return "Buenas noches";
  }

  function armarLeyenda(familia, zon) {
    const donde = zon === "Costa" ? "la Costa (Puerto Cayo, Manabí)" : "la Sierra (Imbabura)";
    return `${saludoEcuador()}, estimados. Les saluda el Ing. Wilson Pérez, analista de Compras y Logística de AgroDávila. Les enviamos la solicitud de cotización de ${familia} para nuestras fincas de ${donde}. Por favor cotizar el total de cada producto; al aprobarse la compra, la factura se emite de manera individual por cada finca, según el detalle del documento. Por favor incluyan el flete hasta las fincas. Si no tienen algún producto, coticen lo que tengan o el equivalente. Muchas gracias.`;
  }

  function zonaProveedor(p) {
    const z = plano(p.zona || "").toLowerCase();
    if (z.includes("nacional")) return "Nacional";
    if (z.includes("costa") || z.includes("cayo") || z.includes("carmen")) return "Costa";
    if (z.includes("sierra") || z.includes("imbabura") || z.includes("ibarra")) return "Sierra";
    return p.zona || "";
  }

  function sugeridosPara(tarjeta, catalogo) {
    const Agd = window.AgdFamilias;
    const out = [];
    for (const p of catalogo || []) {
      if (p.no_usar || p.descartado) continue;
      const tieneWa = !!(p.chat || p.chat_whatsapp || p.telefono);
      const tieneCorreo = p.canal === "correo" && !!p.correo;
      if (!tieneWa && !tieneCorreo) continue;
      const zp = zonaProveedor(p);
      if (zp !== tarjeta.zona && zp !== "Nacional") continue;
      const items = (tarjeta.items || []).filter((it) => Agd && Agd.vende(p, it.familia, it.producto));
      if (!items.length) continue;
      let mejor = "web";
      let mejorOrd = 99;
      for (const it of items) {
        const info = p.familias && p.familias[it.familia];
        const niv = Array.isArray(info) ? info[0] : "si";
        const ord = ORDEN_NIVEL[niv] ?? 99;
        if (ord < mejorOrd) { mejorOrd = ord; mejor = niv; }
      }
      // Si de algunas familias hay historial y de otras solo consta su web, se le pide solo lo del historial
      const conRegistro = mejor === "web" ? items : items.filter((it) => (p.familias[it.familia] || [])[0] !== "web");
      out.push({ p, nivel: mejor, items: conRegistro });
    }
    return out.sort((a, b) => {
      const da = (ORDEN_NIVEL[a.nivel] ?? 99) - (ORDEN_NIVEL[b.nivel] ?? 99);
      if (da !== 0) return da;
      if (b.items.length !== a.items.length) return b.items.length - a.items.length;
      return (a.p.nombre || "").localeCompare(b.p.nombre || "");
    });
  }

  function nombresFamiliasProv(p) {
    const Agd = window.AgdFamilias;
    if (p.familias && Agd) return Object.keys(p.familias).map((f) => Agd.NOMBRE[f] || f);
    return Array.isArray(p.rubros) ? p.rubros : (p.rubro ? [p.rubro] : []);
  }

  function hoyIso() { return new Date().toISOString().slice(0, 10); }

  function yaEnviadoHoy(nombreProv, familia, solicitudes) {
    const hoy = hoyIso();
    const np = plano(nombreProv);
    return (solicitudes || []).some((s) => {
      if (!s.consolidada) return false;
      const f = String(s.creada_en || s.fecha || hoy).slice(0, 10);
      return f === hoy && plano(s.proveedor) === np && plano(s.familia) === plano(familia);
    });
  }

  const estado = { activo: false, conCotizacion: false, seleccionados: {}, agregados: {}, enviando: {}, resultados: {}, confirmando: null };

  function abrir() {
    estado.activo = true;
    const vc = $("#vista-cotizar"), ve = $("#vista-enviadas"), vt = $("#vista-cotizar-todo");
    if (vc) vc.hidden = true;
    if (ve) ve.hidden = true;
    if (vt) vt.hidden = false;
    pintar();
  }

  function cerrar() {
    estado.activo = false;
    const vc = $("#vista-cotizar"), vt = $("#vista-cotizar-todo");
    if (vt) vt.hidden = true;
    if (vc) vc.hidden = false;
  }

  function pintar() {
    const cont = $("#vista-cotizar-todo");
    if (!cont) return;
    const S = window.CotizarEstado || window.__S || { filas: [], cots: {}, catalogo: [], solicitudes: [] };
    const tarjetas = agrupar(S.filas, estado.conCotizacion, S.cots);
    const sinClas = sinClasificarDe(S.filas, estado.conCotizacion, S.cots);
    const Agd = window.AgdFamilias;

    let html = `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px">
      <div>
        <h2 style="margin:0;font-size:20px">Cotizar todo lo pendiente</h2>
        <div class="sub">Una solicitud por grupo de envío y zona. Costa y Sierra siempre separadas.</div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <label style="display:flex;gap:6px;align-items:center;font-size:14px"><input type="checkbox" id="ct-con-cot" ${estado.conCotizacion ? "checked" : ""}> Incluir con 1 o 2 cotizaciones</label>
        <button type="button" class="btn sm" id="ct-volver">Volver a tarjetas</button>
      </div>
    </div>`;

    if (sinClas.length) {
      html += `<div class="aviso" style="margin-bottom:12px">Estos productos no tienen familia clara: cotízalos con las tarjetas normales o corrige su categoría en AgroControl (${esc(sinClas.join(", "))}).</div>`;
    }

    if (!tarjetas.length) {
      html += `<div class="vacio">No hay líneas aprobadas en campo pendientes de cotizar.</div>`;
      cont.innerHTML = html;
      enlazarEventos(tarjetas, S);
      return;
    }

    for (const t of tarjetas) {
      const sug = sugeridosPara(t, S.catalogo);
      const sugMap = new Map(sug.map((s) => [s.p.nombre, s]));
      const extras = estado.agregados[t.id] || [];
      const todosProv = [
        ...sug,
        ...extras.filter((e) => !sugMap.has(e.nombre)).map((p) => ({ p, nivel: "manual", items: t.items }))
      ];
      if (!estado.seleccionados[t.id]) {
        estado.seleccionados[t.id] = new Set(
          sug.filter((s) => s.nivel !== "web" && !s.p.prospecto).map((s) => s.p.nombre)
        );
      }
      const sel = estado.seleccionados[t.id];
      const leyenda = armarLeyenda(t.familia, t.zona);
      const resEnv = estado.resultados[t.id];

      html += `<article class="tarjeta" data-ct-id="${esc(t.id)}" style="margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
          <h3 style="margin:0;font-size:18px">${esc(t.familia)} · ${esc(t.zona)}${t.parte ? ` <span class="etq">${esc(t.parte)}</span>` : ""}</h3>
          <span class="etq zona">${t.items.length} ${t.items.length === 1 ? "producto" : "productos"}</span>
        </div>
        ${t.parte ? `<div class="aviso">Este tipo supera los 60 productos y se dividió automáticamente (${esc(t.parte)}).</div>` : ""}
        <div style="overflow:auto;max-height:280px;border:1px solid var(--bd);border-radius:10px">
          <table style="width:100%;border-collapse:collapse;font-size:13px">
            <thead><tr style="background:#23262B;color:#fff;text-align:left">
              <th style="padding:6px 8px">Producto</th>
              <th style="padding:6px 8px">Familia</th>
              <th style="padding:6px 8px;text-align:right">Total</th>
              <th style="padding:6px 8px">Unidad</th>
              ${t.fincas.map((f) => `<th style="padding:6px 8px;text-align:right">${esc(f)}</th>`).join("")}
            </tr></thead>
            <tbody>
              ${t.items.map((it) => `<tr style="border-bottom:1px solid var(--bd)">
                <td style="padding:6px 8px">${esc(it.producto)}</td>
                <td style="padding:6px 8px;color:var(--t2)">${esc((Agd && Agd.NOMBRE[it.familia]) || it.familia)}</td>
                <td style="padding:6px 8px;text-align:right;font-weight:700">${esc(num(it.total))}</td>
                <td style="padding:6px 8px">${esc(it.unidad)}</td>
                ${t.fincas.map((f) => `<td style="padding:6px 8px;text-align:right;color:var(--t2)">${it.fincas[f] != null ? esc(num(it.fincas[f])) : ""}</td>`).join("")}
              </tr>`).join("")}
            </tbody>
          </table>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <strong style="font-size:14px">Proveedores (${sel.size} seleccionados)</strong>
            <button type="button" class="btn sm ct-agregar-prov" data-ct-id="${esc(t.id)}">+ Agregar proveedor</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            ${todosProv.length ? todosProv.map(({ p, nivel, items }) => {
              const zp = zonaProveedor(p);
              const otra = zp && zp !== t.zona && zp !== "Nacional";
              const famsTip = Array.from(new Set(items.map((i) => (Agd && Agd.NOMBRE[i.familia]) || i.familia))).join(", ");
              const esCorreo = p.canal === "correo" && p.correo;
              return `<label title="${esc(famsTip)}" style="display:flex;align-items:center;gap:6px;border:1px solid var(--bd);border-radius:10px;padding:6px 10px;font-size:13px;cursor:pointer">
                <input type="checkbox" class="ct-chk-prov" data-ct-id="${esc(t.id)}" value="${esc(p.nombre)}" ${sel.has(p.nombre) ? "checked" : ""}>
                <span>${esc(p.nombre)} <small style="color:var(--t2)">(${items.length} de ${t.items.length} productos)</small>${nivel === "web" ? ` <span class="etq">según su web</span>` : ""}${p.prospecto ? ` <span class="etq">nuevo · sin verificar</span>` : ""}${esCorreo ? ` <span class="etq">por correo: ${esc(p.correo)}</span>` : ""}${otra ? ` <span class="etq">Otra zona: ${esc(zp)}</span>` : ""}</span>
              </label>`;
            }).join("") : `<span class="sub">No hay proveedores sugeridos para esta zona y familia. Usa «+ Agregar proveedor».</span>`}
          </div>
        </div>
        <details style="font-size:13px;background:var(--bg);padding:8px 10px;border-radius:10px">
          <summary style="cursor:pointer;font-weight:600">Vista previa del mensaje</summary>
          <p style="margin:8px 0 0;white-space:pre-wrap">${esc(leyenda)}</p>
        </details>
        <div class="ct-aviso-box" data-ct-aviso="${esc(t.id)}"></div>
        ${resEnv ? `<div class="aviso" style="background:var(--azbg,#E6EEF6);color:var(--az,#2E5E8E)">Sale por WhatsApp en ~1 minuto. Enviadas: ${resEnv.map((r) => `${esc(r.proveedor)} (${esc(r.estado)})`).join(", ")}</div>` : ""}
        <div style="display:flex;justify-content:flex-end">
          <button type="button" class="btn p ct-enviar" data-ct-id="${esc(t.id)}" ${estado.enviando[t.id] ? "disabled" : ""}>Enviar a ${sel.size} ${sel.size === 1 ? "proveedor" : "proveedores"}</button>
        </div>
      </article>`;
    }

    html += `<div class="capa" id="ct-capa-confirm" role="dialog" aria-modal="true">
      <div class="dialogo" id="ct-confirm-body"></div>
    </div>`;
    html += `<div class="capa" id="ct-capa-prov" role="dialog" aria-modal="true">
      <div class="dialogo">
        <h3>Agregar proveedor</h3>
        <input id="ct-prov-buscar" type="search" placeholder="Buscar por nombre o rubro…" style="width:100%;min-height:40px;margin:8px 0;border-radius:10px;border:1px solid var(--bd);padding:8px">
        <div class="lista-prov" id="ct-prov-lista"></div>
        <div style="display:flex;justify-content:flex-end;margin-top:10px"><button type="button" class="btn sm" id="ct-prov-cerrar">Cerrar</button></div>
      </div>
    </div>`;

    cont.innerHTML = html;
    enlazarEventos(tarjetas, S);
  }

  function enlazarEventos(tarjetas, S) {
    const volver = $("#ct-volver");
    if (volver) volver.onclick = cerrar;
    const chkCot = $("#ct-con-cot");
    if (chkCot) chkCot.onchange = () => { estado.conCotizacion = chkCot.checked; pintar(); };

    document.querySelectorAll(".ct-chk-prov").forEach((chk) => {
      chk.onchange = () => {
        const id = chk.getAttribute("data-ct-id");
        if (!estado.seleccionados[id]) estado.seleccionados[id] = new Set();
        if (chk.checked) estado.seleccionados[id].add(chk.value);
        else estado.seleccionados[id].delete(chk.value);
        pintar();
      };
    });

    document.querySelectorAll(".ct-agregar-prov").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-ct-id");
        const capa = $("#ct-capa-prov"), lista = $("#ct-prov-lista"), bus = $("#ct-prov-buscar");
        const renderLista = (q) => {
          const nq = plano(q).toLowerCase();
          const items = (S.catalogo || []).filter((p) => {
            if (p.no_usar || p.descartado) return false;
            if (!nq) return true;
            const txt = p.nombre + " " + nombresFamiliasProv(p).join(" ");
            return plano(txt).toLowerCase().includes(nq);
          }).slice(0, 30);
          lista.innerHTML = items.map((p) => `<button type="button" data-nombre="${esc(p.nombre)}">${esc(p.nombre)}<small>${esc(nombresFamiliasProv(p).slice(0, 3).join(" · "))} · ${esc(p.zona || "")}</small></button>`).join("");
          lista.querySelectorAll("button").forEach((b) => {
            b.onclick = () => {
              const nom = b.getAttribute("data-nombre");
              const prov = (S.catalogo || []).find((x) => x.nombre === nom);
              if (prov) {
                estado.agregados[id] = estado.agregados[id] || [];
                estado.agregados[id].push(prov);
                estado.seleccionados[id] = estado.seleccionados[id] || new Set();
                estado.seleccionados[id].add(prov.nombre);
              }
              capa.classList.remove("ver");
              pintar();
            };
          });
        };
        bus.value = "";
        renderLista("");
        bus.oninput = () => renderLista(bus.value);
        $("#ct-prov-cerrar").onclick = () => capa.classList.remove("ver");
        capa.classList.add("ver");
      };
    });

    document.querySelectorAll(".ct-enviar").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-ct-id");
        const t = tarjetas.find((x) => x.id === id);
        if (!t) return;
        const sel = Array.from(estado.seleccionados[id] || []);
        const avisoBox = document.querySelector(`[data-ct-aviso="${id}"]`);
        if (!sel.length) {
          if (avisoBox) avisoBox.innerHTML = `<div class="aviso">Marca al menos un proveedor antes de enviar.</div>`;
          return;
        }
        const Agd = window.AgdFamilias;
        const sugMap = new Map(sugeridosPara(t, S.catalogo).map((s) => [s.p.nombre, s]));
        const provs = sel.map((n) => {
          const s = sugMap.get(n);
          if (s) return { p: s.p, items: s.items, noConsta: false };
          const p = (S.catalogo || []).find((x) => x.nombre === n) || { nombre: n };
          const vendeAlguna = Agd ? t.items.some((it) => Agd.vende(p, it.familia, it.producto)) : true;
          return { p, items: t.items, noConsta: !vendeAlguna };
        });
        const otrasZonas = provs.filter(({ p }) => { const zp = zonaProveedor(p); return zp && zp !== t.zona && zp !== "Nacional"; });
        const repetidos = provs.filter(({ p }) => yaEnviadoHoy(p.nombre, t.familia, S.solicitudes));

        const capa = $("#ct-capa-confirm"), body = $("#ct-confirm-body");
        body.innerHTML = `<h3>Confirmar envío</h3>
          <p>Documento: <strong>${esc(t.familia)} · ${esc(t.zona)}${t.parte ? ` (${esc(t.parte)})` : ""}</strong></p>
          <p>Productos: <strong>${t.items.length}</strong> · Proveedores: <strong>${provs.length}</strong></p>
          <ul>${provs.map(({ p, items, noConsta }) => `<li>${esc(p.nombre)} — ${items.length} ${items.length === 1 ? "producto" : "productos"}${p.canal === "correo" && p.correo ? ` · <em>por correo (${esc(p.correo)})</em>` : ""}${noConsta ? ` · <span class="etq">No consta que venda esto</span>` : ""}</li>`).join("")}</ul>
          ${otrasZonas.length ? `<div class="aviso">Atención: ${otrasZonas.map(({ p }) => esc(p.nombre)).join(", ")} es de otra zona. Confirma que incluye el flete hasta ${esc(t.zona)}.</div>` : ""}
          ${repetidos.length ? `<div class="aviso">Ya se envió ${esc(t.familia)} hoy a: ${repetidos.map(({ p }) => esc(p.nombre)).join(", ")}.</div>` : ""}
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
            <button type="button" class="btn sm" id="ct-conf-cancel">Cancelar</button>
            <button type="button" class="btn sm p" id="ct-conf-ok">Confirmar y enviar</button>
          </div>`;
        capa.classList.add("ver");
        $("#ct-conf-cancel").onclick = () => capa.classList.remove("ver");
        $("#ct-conf-ok").onclick = async () => {
          capa.classList.remove("ver");
          estado.enviando[id] = true;
          pintar();
          const leyenda = armarLeyenda(t.familia, t.zona);
          const res = [];
          for (const { p, items } of provs) {
            if (!items || !items.length) continue;
            try {
              await window.AgdNube.crearSolicitudCotizacion({
                consolidada: true,
                familia: t.familia,
                zona: t.zona,
                parte: t.parte || "",
                proveedor: p.nombre,
                chat: p.chat || p.chat_whatsapp || p.telefono || "",
                telefono: p.telefono || "",
                canal: p.canal || "whatsapp",
                correo: p.correo || "",
                items: items.map((it) => ({ producto: it.producto, unidad: it.unidad, total: it.total, fincas: it.fincas, familia: it.familia })),
                leyenda,
                origen: "cotizar_todo"
              });
              res.push({ proveedor: p.nombre, estado: "en cola" });
            } catch (e) {
              res.push({ proveedor: p.nombre, estado: "error" });
            }
          }
          estado.enviando[id] = false;
          estado.resultados[id] = res;
          pintar();
        };
      };
    });
  }

  window.CotizarTodo = { abrir, cerrar, agrupar, familiaDe, zona, armarLeyenda };
})();
