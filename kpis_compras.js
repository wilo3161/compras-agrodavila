/* Indicadores clave (KPI) de Compras AgroDávila.
   Funciones puras sin acceso al DOM. Módulo UMD compatible con navegador (window.KpisCompras) y Node (module.exports).
   Regla de oro: nunca inventar cifras; cuando AgroControl no registra el dato, el estado es "falta_dato". */
(function (root, factory) {
  "use strict";
  if (typeof module !== "undefined" && module.exports) {
    module.exports = factory(require("./etapas.js"));
  } else {
    root.KpisCompras = factory(root.AgdReglas);
  }
})(typeof window !== "undefined" ? window : globalThis, function (R) {
  "use strict";
  if (!R) throw new Error("Falta etapas.js (AgdReglas)");

  const ALIAS_PROVEEDOR = {
    "KYWI": "COMERCIAL KYWI",
    "COMERCIAL KYWI": "COMERCIAL KYWI",
    "KLEVER ESTEBAN POZO YEPEZ": "POZO YEPEZ KLEBER ESTEBAN",
    "POZO YEPEZ KLEBER ESTEBAN": "POZO YEPEZ KLEBER ESTEBAN"
  };

  function aStr(v) {
    return v == null ? "" : String(v).trim();
  }

  function aFloat(v) {
    if (v == null || v === "" || v === "-") return 0;
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    const n = Number(String(v).trim().replace(/[$,\s]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }

  function campo(fila, ...claves) {
    if (!fila) return "";
    for (const k of claves) {
      if (Object.prototype.hasOwnProperty.call(fila, k) && fila[k] != null && fila[k] !== "") {
        return fila[k];
      }
    }
    return "";
  }

  function tieneOC(fila) {
    if (typeof R.tieneOC === "function") return R.tieneOC(fila);
    return !!(
      aStr(campo(fila, "oc_codigo", "OC (código)", "Orden de compra (código)")) ||
      aStr(campo(fila, "numero_oc", "N° OC", "N° Orden Compra")) ||
      aStr(campo(fila, "oc_creada", "F. OC creada"))
    );
  }

  function claveOC(fila) {
    if (typeof R.claveOC === "function") return R.claveOC(fila);
    return (
      aStr(campo(fila, "oc_codigo", "OC (código)", "Orden de compra (código)")) ||
      aStr(campo(fila, "numero_oc", "N° OC", "N° Orden Compra")) ||
      aStr(campo(fila, "linea", "Línea")) ||
      aStr(campo(fila, "pedido", "Pedido"))
    );
  }

  function redondear(v, dec) {
    const f = Math.pow(10, dec);
    return Math.round((Number(v) + Number.EPSILON) * f) / f;
  }

  function aMsUTC(ymd) {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
    const [y, m, d] = ymd.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  }

  function sumarDias(ymd, dias) {
    const ms = aMsUTC(ymd);
    if (ms == null) return "";
    const dt = new Date(ms + Math.round(dias) * 86400000);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function diffDias(ymdInicio, ymdFin) {
    const m1 = aMsUTC(ymdInicio);
    const m2 = aMsUTC(ymdFin);
    if (m1 == null || m2 == null) return null;
    return Math.round((m2 - m1) / 86400000);
  }

  function hoyDesdeOpts(opts) {
    return (opts && opts.hoy) ? R.fechaLocal(opts.hoy) : R.hoyEcuador();
  }

  function recDeLinea(fila, opts) {
    const mapa = opts && opts.recPorLinea;
    if (!mapa || typeof mapa !== "object") return null;
    const lin = aStr(campo(fila, "linea", "Línea"));
    return lin && mapa[lin] ? mapa[lin] : null;
  }

  function fechaEntregaLinea(fila, rec) {
    const fDirecta = R.fechaLocal(campo(fila, "f_entrega", "F. entrega", "Fecha Entrega"));
    if (fDirecta) return fDirecta;
    if (rec && typeof rec === "object") {
      const fRec = R.fechaLocal(rec.f_entrega || rec.fecha_entrega || rec.fecha);
      if (fRec) return fRec;
    }
    return "";
  }

  function normalizarProveedor(nombre) {
    const raw = aStr(nombre);
    if (!raw) return "";
    let s = raw
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase();
    // Quitar formas societarias comunes (con o sin puntos/espacios)
    s = s.replace(/\bCIA\.?\s*LTDA\.?\b/g, " ");
    s = s.replace(/\bC\.?\s*LTDA\.?\b/g, " ");
    s = s.replace(/\bS\.?\s*A\.?\s*S\.?\b/g, " ");
    s = s.replace(/\bS\.?\s*C\.?\s*C\.?\b/g, " ");
    s = s.replace(/\bS\.?\s*A\.?\b/g, " ");
    s = s.replace(/\./g, " ");
    s = s.replace(/\s+/g, " ").trim();
    return ALIAS_PROVEEDOR[s] || s;
  }

  function fmtUsdCorto(v) {
    return "$" + (Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /**
   * 1. OTIF de proveedores (por OC).
   * Completa = todas sus líneas tienen entrega; a tiempo = última entrega <= fecha prometida.
   */
  function otif(filas, opts) {
    const hoy = hoyDesdeOpts(opts);
    const porOc = new Map();

    for (const fila of (filas || [])) {
      const rec = recDeLinea(fila, opts);
      const et = R.clasificarEtapa(fila, rec);
      if (et.aparte) continue;
      if (!tieneOC(fila)) continue;

      const oc = claveOC(fila);
      if (!oc) continue;
      if (!porOc.has(oc)) {
        porOc.set(oc, {
          fOcCreada: "",
          maxDiasOfrec: 0,
          totalLineas: 0,
          entregadas: 0,
          ultimaEntrega: ""
        });
      }
      const g = porOc.get(oc);
      g.totalLineas += 1;

      const fOc = R.fechaLocal(campo(fila, "oc_creada", "F. OC creada"));
      if (fOc && (!g.fOcCreada || fOc < g.fOcCreada)) g.fOcCreada = fOc;

      const diasOf = aFloat(campo(fila, "dias_entrega_ofrec", "Días entrega ofrecidos"));
      if (diasOf > g.maxDiasOfrec) g.maxDiasOfrec = diasOf;

      const fEnt = fechaEntregaLinea(fila, rec);
      if (fEnt) {
        g.entregadas += 1;
        if (!g.ultimaEntrega || fEnt > g.ultimaEntrega) g.ultimaEntrega = fEnt;
      }
    }

    let sinPlazo = 0;
    let enPlazoSinVencer = 0;
    let denom = 0;
    let okOtif = 0;
    let sinEntrega = 0; // vencidas sin ninguna entrega anotada: pesan en contra aunque quizá sí llegaron

    for (const g of porOc.values()) {
      if (!g.fOcCreada || g.maxDiasOfrec <= 0) {
        sinPlazo += 1;
        continue;
      }
      const fPrometida = sumarDias(g.fOcCreada, g.maxDiasOfrec);
      const vencida = !!(fPrometida && hoy && fPrometida <= hoy);
      const algunaEntrega = g.entregadas > 0;
      if (!vencida && !algunaEntrega) {
        enPlazoSinVencer += 1;
        continue;
      }
      denom += 1;
      if (!algunaEntrega) sinEntrega += 1;
      const completa = g.entregadas === g.totalLineas;
      const aTiempo = !!(g.ultimaEntrega && fPrometida && g.ultimaEntrega <= fPrometida);
      if (completa && aTiempo) okOtif += 1;
    }

    if (denom === 0) {
      const extras = [];
      if (sinPlazo > 0) extras.push(`${sinPlazo} OC sin plazo`);
      if (enPlazoSinVencer > 0) extras.push(`${enPlazoSinVencer} aún en plazo`);
      return {
        valor: null,
        unidad: "%",
        detalle: extras.length
          ? `Sin OC evaluables (${extras.join(" · ")}).`
          : "Sin órdenes de compra evaluables en el filtro.",
        n: 0,
        estado: "sin_datos"
      };
    }

    const valor = redondear((okOtif / denom) * 100, 1);
    const partes = [`${okOtif} de ${denom} OC completas y a tiempo`];
    if (sinEntrega > 0) partes.push(`${sinEntrega} vencidas sin entrega anotada en AgroControl`);
    if (sinPlazo > 0) partes.push(`${sinPlazo} sin plazo`);
    partes.push("completa = todas sus líneas entregadas (sin cantidad recibida)");
    return {
      valor,
      unidad: "%",
      detalle: partes.join(" · "),
      n: denom,
      estado: "ok"
    };
  }

  /**
   * 2. Ahorro en compras (documentado por comparación de cotizaciones).
   */
  function ahorro(filas, opts) {
    let sumaAhorro = 0;
    let sumaBase = 0;
    let n = 0;

    for (const fila of (filas || [])) {
      const rec = recDeLinea(fila, opts);
      const et = R.clasificarEtapa(fila, rec);
      if (et.aparte || !et.autorizado) continue;

      const prom = aFloat(campo(fila, "precio_prom", "Precio unit. promedio"));
      const sel = aFloat(campo(fila, "precio_sel", "Precio unit. elegido"));
      const cant = aFloat(campo(fila, "cantidad", "Cantidad"));
      if (prom > 0 && sel > 0 && cant > 0) {
        sumaAhorro += R.ahorroDocumentadoLinea(fila, rec);
        sumaBase += prom * cant;
        n += 1;
      }
    }

    if (n === 0 || sumaBase <= 0) {
      return {
        valor: null,
        unidad: "USD",
        detalle: "Sin líneas autorizadas con precio promedio cotizado.",
        n: 0,
        estado: "sin_datos"
      };
    }

    const valor = redondear(sumaAhorro, 2);
    const pct = redondear((sumaAhorro / sumaBase) * 100, 1);
    return {
      valor,
      unidad: "USD",
      pct,
      detalle: `${pct.toFixed(1)} % sobre ${fmtUsdCorto(sumaBase)} cotizado en promedio (${n} líneas autorizadas)`,
      n,
      estado: "ok"
    };
  }

  /**
   * 3. Rotación de materia prima e insumos (falta inventario en AgroControl).
   */
  function rotacionMP() {
    return {
      valor: null,
      unidad: "veces",
      detalle: "AgroControl no registra inventario. Hace falta el inventario por finca (existencias y consumo) para calcularlo.",
      n: 0,
      estado: "falta_dato"
    };
  }

  /**
   * 4. Días de cobertura de inventario (falta inventario en AgroControl).
   */
  function diasCobertura() {
    return {
      valor: null,
      unidad: "días",
      detalle: "AgroControl no registra inventario. Hace falta el inventario por finca (existencias y consumo) para calcularlo.",
      n: 0,
      estado: "falta_dato"
    };
  }

  /**
   * 5. Concentración de proveedores (Top 5 sobre el gasto autorizado).
   */
  function concentracionTop5(filas, opts) {
    const porProv = new Map();
    let total = 0;

    for (const fila of (filas || [])) {
      const rec = recDeLinea(fila, opts);
      const et = R.clasificarEtapa(fila, rec);
      if (et.aparte || !et.autorizado) continue;
      const monto = R.montoLinea(fila);
      if (monto <= 0) continue;
      const prov = normalizarProveedor(campo(fila, "proveedor", "Proveedor", "Proveedor Seleccionado"));
      if (!prov) continue;
      porProv.set(prov, (porProv.get(prov) || 0) + monto);
      total += monto;
    }

    if (total <= 0 || porProv.size === 0) {
      return {
        valor: null,
        unidad: "%",
        detalle: "Sin gasto autorizado con proveedor en el filtro.",
        n: 0,
        estado: "sin_datos"
      };
    }

    const ordenados = [...porProv.entries()].sort((a, b) => b[1] - a[1]);
    const top5 = ordenados.slice(0, 5);
    const sumaTop5 = top5.reduce((s, [, m]) => s + m, 0);
    const valor = redondear((sumaTop5 / total) * 100, 1);
    const listaTop = top5.map(([nom, m]) => `${nom} (${redondear((m / total) * 100, 1).toFixed(1)} %)`).join(", ");

    return {
      valor,
      unidad: "%",
      detalle: listaTop,
      n: porProv.size,
      estado: "ok"
    };
  }

  /**
   * 6. Cumplimiento del plan de compras (líneas autorizadas que ya tienen OC).
   */
  function cumplimientoPlan(filas, opts) {
    const hoy = hoyDesdeOpts(opts);
    let programadas = 0;
    let ejecutadas = 0;
    let esperanMas7 = 0;

    for (const fila of (filas || [])) {
      const rec = recDeLinea(fila, opts);
      const et = R.clasificarEtapa(fila, rec);
      if (et.aparte) continue;

      const fAut = R.fechaLocal(campo(fila, "f_autorizacion", "F. autorización", "Fecha Autorización"));
      const esProgramada = !!(et.autorizado || fAut);
      if (!esProgramada) continue;

      programadas += 1;
      if (tieneOC(fila)) {
        ejecutadas += 1;
      } else {
        const fBase = fAut || R.fechaLocal(campo(fila, "creado", "F. pedido"));
        const dias = fBase && hoy ? diffDias(fBase, hoy) : null;
        if (dias != null && dias > 7) esperanMas7 += 1;
      }
    }

    if (programadas === 0) {
      return {
        valor: null,
        unidad: "%",
        detalle: "Sin líneas aprobadas en el filtro.",
        n: 0,
        estado: "sin_datos"
      };
    }

    const valor = redondear((ejecutadas / programadas) * 100, 1);
    return {
      valor,
      unidad: "%",
      detalle: `${ejecutadas} con OC de ${programadas} aprobadas · ${esperanMas7} esperan OC hace más de 7 días`,
      n: programadas,
      estado: "ok"
    };
  }

  /**
   * 7. Ciclo de pago (DPO): real si hay >= 5 líneas pagadas, si no pactado (ambos ponderados por monto).
   */
  function dpo(filas, opts) {
    let sumPactadoMonto = 0;
    let sumPactadoDiasMonto = 0;
    let nPactado = 0;

    let sumRealMonto = 0;
    let sumRealDiasMonto = 0;
    let nPagadas = 0;

    for (const fila of (filas || [])) {
      const rec = recDeLinea(fila, opts);
      const et = R.clasificarEtapa(fila, rec);
      if (et.aparte) continue;

      const monto = R.montoLinea(fila);
      if (monto <= 0) continue;

      if (tieneOC(fila)) {
        const tipoPago = R.normTexto(campo(fila, "tipo_pago", "Tipo de pago"));
        const plazoRaw = campo(fila, "plazo_credito", "Días crédito", "dias_credito", "Plazo crédito");
        const tienePlazoNum = plazoRaw !== "" && plazoRaw != null && plazoRaw !== "-";
        let diasPact = null;
        if (tipoPago.includes("contado") && !tipoPago.includes("credito")) {
          diasPact = 0;
        } else if (tienePlazoNum) {
          diasPact = Math.max(0, aFloat(plazoRaw));
        } else if (tipoPago.includes("contado")) {
          diasPact = 0;
        }
        if (diasPact != null) {
          sumPactadoMonto += monto;
          sumPactadoDiasMonto += diasPact * monto;
          nPactado += 1;
        }
      }

      const fPago = R.fechaLocal(campo(fila, "f_pago_real", "F. pago realizado", "Fecha Pago Realizado"));
      if (fPago) {
        const fBase = fechaEntregaLinea(fila, rec) || R.fechaLocal(campo(fila, "oc_creada", "F. OC creada"));
        const diasReal = fBase ? diffDias(fBase, fPago) : null;
        if (diasReal != null) {
          sumRealMonto += monto;
          sumRealDiasMonto += diasReal * monto;
          nPagadas += 1;
        }
      }
    }

    const pactadoVal = sumPactadoMonto > 0 ? redondear(sumPactadoDiasMonto / sumPactadoMonto, 1) : null;
    const realVal = sumRealMonto > 0 ? redondear(sumRealDiasMonto / sumRealMonto, 1) : null;

    if (nPagadas >= 5 && realVal != null) {
      const extraPact = pactadoVal != null ? ` · pactado: ${pactadoVal.toFixed(1)} días` : "";
      return {
        valor: realVal,
        unidad: "días",
        modo: "real",
        pactado: pactadoVal,
        real: realVal,
        detalle: `Pago real sobre ${nPagadas} líneas pagadas${extraPact}`,
        n: nPagadas,
        estado: "ok"
      };
    }

    if (pactadoVal != null) {
      return {
        valor: pactadoVal,
        unidad: "días",
        modo: "pactado",
        pactado: pactadoVal,
        real: realVal,
        detalle: `Plazo pactado en ${nPactado} líneas con OC (${nPagadas} pagos registrados; se requieren 5 para pago real)`,
        n: nPactado,
        estado: "ok"
      };
    }

    return {
      valor: null,
      unidad: "días",
      modo: null,
      pactado: null,
      real: null,
      detalle: "Sin líneas con OC ni pagos registrados para calcular el ciclo de pago.",
      n: 0,
      estado: "sin_datos"
    };
  }

  /**
   * 8. Reclamos a proveedores (sin registro en AgroControl).
   */
  function reclamos() {
    return {
      valor: null,
      unidad: "%",
      detalle: "No hay registro de reclamos. Hace falta anotar cada reclamo (OC, proveedor, motivo) al recibir.",
      n: 0,
      estado: "falta_dato"
    };
  }

  function todos(filas, opts) {
    return {
      otif: otif(filas, opts),
      ahorro: ahorro(filas, opts),
      rotacionMP: rotacionMP(filas, opts),
      diasCobertura: diasCobertura(filas, opts),
      concentracionTop5: concentracionTop5(filas, opts),
      cumplimientoPlan: cumplimientoPlan(filas, opts),
      dpo: dpo(filas, opts),
      reclamos: reclamos(filas, opts)
    };
  }

  return {
    ALIAS_PROVEEDOR,
    normalizarProveedor,
    otif,
    ahorro,
    rotacionMP,
    diasCobertura,
    concentracionTop5,
    cumplimientoPlan,
    dpo,
    reclamos,
    todos
  };
});
