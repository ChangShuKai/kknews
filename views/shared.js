/* KKNews 共用前端核心工具模組 (Theme / WebAuthn Passkey / Proverb Card Canvas Renderer) */
(function (global) {
  "use strict";

  const NO_LINE_START = new Set("，。、！？；：）》」』】〕…,.!?:;)]}");
  const DEFAULT_CARD_FONT = '"Reggae One","Noto Serif TC",serif';
  const DEFAULT_FONT_MAP = {
    reggae: '"Reggae One","Noto Serif TC",cursive,serif',
    serif: '"Noto Serif TC","Songti TC","Source Han Serif TC",Georgia,serif',
    sans: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang TC","Noto Sans TC",sans-serif',
  };

  function initThemeController(onToggle) {
    try {
      const saved = localStorage.getItem("kk_theme");
      const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      const theme = saved || (prefersDark ? "dark" : "light");
      document.documentElement.setAttribute("data-theme", theme);
      const updateBtn = () => {
        const btn = document.getElementById("themeToggleBtn");
        if (!btn) return;
        const isDark = document.documentElement.getAttribute("data-theme") === "dark";
        btn.innerHTML = isDark
          ? '<svg class="ui-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>'
          : '<svg class="ui-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
        btn.title = isDark ? "切換為淺色模式" : "切換為深色模式";
      };
      updateBtn();
      const btn = document.getElementById("themeToggleBtn");
      if (btn) {
        btn.onclick = () => {
          const isDark = document.documentElement.getAttribute("data-theme") === "dark";
          const next = isDark ? "light" : "dark";
          document.documentElement.setAttribute("data-theme", next);
          try { localStorage.setItem("kk_theme", next); } catch {}
          updateBtn();
          if (typeof onToggle === "function") onToggle(next);
        };
      }
    } catch {}
  }

  function b64urlToUint8(b64url) {
    const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
    const b64 = (b64url + pad).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(b64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function bufToB64url(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  async function postJson(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  }

  async function registerPasskey(scope = "user") {
    const { res: optRes, data: opts } = await postJson("/api/passkey/register-options", { scope });
    if (!optRes.ok || !opts.challenge) {
      throw new Error(opts.error || "無法初始化 Passkey 綁定");
    }

    const publicKey = {
      challenge: b64urlToUint8(opts.challenge),
      rp: opts.rp,
      user: {
        id: b64urlToUint8(opts.user.id),
        name: opts.user.name,
        displayName: opts.user.displayName,
      },
      pubKeyCredParams: opts.pubKeyCredParams,
      authenticatorSelection: opts.authenticatorSelection,
      timeout: opts.timeout || 60000,
    };
    if (Array.isArray(opts.excludeCredentials) && opts.excludeCredentials.length) {
      publicKey.excludeCredentials = opts.excludeCredentials.map(c => ({
        id: b64urlToUint8(c.id),
        type: "public-key",
      }));
    }

    const cred = await navigator.credentials.create({ publicKey });
    if (!cred) throw new Error("已取消 Passkey 綁定");

    let pubKeyB64 = "";
    let pubKeyAlg = -7;
    try {
      if (cred.response.getPublicKey) {
        const pkBuf = cred.response.getPublicKey();
        if (pkBuf) pubKeyB64 = bufToB64url(pkBuf);
      }
      if (cred.response.getPublicKeyAlgorithm) {
        pubKeyAlg = cred.response.getPublicKeyAlgorithm();
      }
    } catch {}

    const { res: verRes, data: vj } = await postJson("/api/passkey/register-verify", {
      challengeToken: opts.challengeToken,
      credential: {
        id: cred.id,
        rawId: bufToB64url(cred.rawId),
        type: cred.type,
        clientDataJSON: bufToB64url(cred.response.clientDataJSON),
        attestationObject: bufToB64url(cred.response.attestationObject),
        publicKey: pubKeyB64,
        publicKeyAlgorithm: pubKeyAlg,
        transports: cred.response.getTransports ? cred.response.getTransports() : ["internal", "hybrid"],
      },
    });
    if (!verRes.ok || !vj.ok) throw new Error(vj.error || "Passkey 儲存失敗");
    return vj;
  }

  async function authenticatePasskey({ scope = "user", email = "" } = {}) {
    const payload = email ? { scope, email } : { scope };
    const { res: optRes, data: opts } = await postJson("/api/passkey/login-options", payload);
    if (!optRes.ok || !opts.challenge) {
      throw new Error(opts.error || "無法初始化 Passkey 驗證");
    }

    const publicKey = {
      challenge: b64urlToUint8(opts.challenge),
      rpId: opts.rpId || location.hostname,
      timeout: opts.timeout || 60000,
      userVerification: "required",
    };
    if (Array.isArray(opts.allowCredentials) && opts.allowCredentials.length > 0) {
      publicKey.allowCredentials = opts.allowCredentials.map(c => ({
        id: b64urlToUint8(c.id),
        type: "public-key",
        transports: c.transports || ["internal", "hybrid"],
      }));
    }

    const assertion = await navigator.credentials.get({ publicKey });
    if (!assertion) throw new Error("已取消 Passkey 驗證");

    const { res: verRes, data: vj } = await postJson("/api/passkey/login-verify", {
      challengeToken: opts.challengeToken,
      credential: {
        id: assertion.id,
        rawId: bufToB64url(assertion.rawId),
        type: assertion.type,
        clientDataJSON: bufToB64url(assertion.response.clientDataJSON),
        authenticatorData: bufToB64url(assertion.response.authenticatorData),
        signature: bufToB64url(assertion.response.signature),
        userHandle: assertion.response.userHandle ? bufToB64url(assertion.response.userHandle) : "",
      },
    });
    if (!verRes.ok || !vj.ok) {
      throw new Error(vj.error || "Passkey 驗證未通過，請確認是否已綁定此裝置");
    }
    return vj;
  }

  function isColorDark(hex) {
    if (!hex || typeof hex !== "string") return false;
    let c = hex.replace("#", "");
    if (c.length === 3) c = c.split("").map(x => x + x).join("");
    const num = parseInt(c, 16);
    if (isNaN(num)) return false;
    return ((num >> 16) & 255) * 0.299 + ((num >> 8) & 255) * 0.587 + (num & 255) * 0.114 < 128;
  }

  function drawCinnabarSeal(ctx, name, x, y, size = 42) {
    const clean = String(name || "").replace(/^[—\-\s@✦]+|[✦\s]+$/g, "").trim();
    if (!clean || clean === "署名") return;

    ctx.save();
    const sealRed = "#b91c1c";
    ctx.strokeStyle = sealRed;
    ctx.fillStyle = sealRed;
    ctx.lineWidth = 2.4;

    const r = 5;
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, r);
    ctx.stroke();

    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.roundRect(x + 2.5, y + 2.5, size - 5, size - 5, r - 1.5);
    ctx.stroke();

    const chars = Array.from(clean).slice(0, 4);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (chars.length === 1) {
      ctx.font = `900 ${Math.round(size * 0.52)}px "Noto Serif TC", serif`;
      ctx.fillText(chars[0], x + size / 2, y + size / 2 + 1);
    } else if (chars.length === 2) {
      ctx.font = `900 ${Math.round(size * 0.42)}px "Noto Serif TC", serif`;
      const half = size / 2;
      ctx.fillText(chars[0], x + size / 2, y + half * 0.54);
      ctx.fillText(chars[1], x + size / 2, y + half * 1.48);
    } else {
      ctx.font = `900 ${Math.round(size * 0.35)}px "Noto Serif TC", serif`;
      ctx.fillText(chars[0], x + size * 0.72, y + size * 0.32);
      ctx.fillText(chars[1], x + size * 0.72, y + size * 0.72);
      ctx.fillText(chars[2], x + size * 0.28, y + size * 0.32);
      ctx.fillText(chars.length === 3 ? "印" : chars[3], x + size * 0.28, y + size * 0.72);
    }
    ctx.restore();
  }

  function wrapText(ctx, text, maxW) {
    const lines = [];
    for (const para of String(text || "").split("\n")) {
      if (!para) { lines.push(""); continue; }
      let tokens;
      if (typeof Intl !== "undefined" && Intl.Segmenter) {
        const seg = new Intl.Segmenter("zh-Hant", { granularity: "word" });
        tokens = [];
        for (const s of seg.segment(para)) {
          const t = s.segment;
          if (/^[\u4e00-\u9fa5]+$/.test(t) && t.length > 1) tokens.push(...t.split(""));
          else tokens.push(t);
        }
      } else {
        tokens = Array.from(para);
      }
      let line = "";
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        const test = line + token;
        if (ctx.measureText(test).width > maxW && line) {
          if (NO_LINE_START.has(token[0]) && line.length > 1) {
            lines.push(line.slice(0, -1));
            line = line.slice(-1) + token;
          } else {
            lines.push(line);
            line = token.trimStart();
          }
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  function computeLayoutFontSize(layout, len, sScale, baseFontSize) {
    if (baseFontSize) {
      if (layout === "vertical") {
        let s = Math.round(baseFontSize * 0.78);
        if (len > 60) s = Math.round(s * 0.75);
        else if (len > 35) s = Math.round(s * 0.86);
        return Math.round(s * sScale);
      }
      if (layout === "quote" || layout === "framed") {
        let s = Math.round(baseFontSize * 0.88);
        if (len > 60) s = Math.round(s * 0.68);
        else if (len > 35) s = Math.round(s * 0.8);
        return Math.round(s * sScale);
      }
      if (layout === "poster") {
        let s = Math.round(baseFontSize * 0.92);
        if (len > 60) s = Math.round(s * 0.68);
        else if (len > 35) s = Math.round(s * 0.8);
        return Math.round(s * sScale);
      }
      let s = baseFontSize;
      if (len > 65) s = Math.round(s * 0.64);
      else if (len > 40) s = Math.round(s * 0.75);
      else if (len > 25) s = Math.round(s * 0.86);
      return Math.round(s * sScale);
    }
    const base = layout === "vertical"
      ? (len > 60 ? 40 : len > 35 ? 46 : 54)
      : (layout === "quote" || layout === "framed")
        ? (len > 60 ? 42 : len > 35 ? 50 : 62)
        : layout === "poster"
          ? (len > 60 ? 44 : len > 35 ? 52 : 64)
          : (len > 65 ? 44 : len > 40 ? 52 : len > 25 ? 60 : 68);
    return Math.round(base * sScale);
  }

  function drawProverbCard(cv, text, author, style = {}, opts = {}) {
    if (!cv) return;
    const W = 768, H = 1024;
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.clearRect(0, 0, W, H);

    const layout = style?.layout || "classic";
    const fontMap = opts.fontMap || DEFAULT_FONT_MAP;
    const defaultFont = opts.defaultFont || DEFAULT_CARD_FONT;
    const cardFont = (fontMap && fontMap[style?.font]) || defaultFont;
    const sScale = Number(style?.sizeScale) || 1.0;
    const showSeal = style?.showSeal !== false;
    const bg = style?.bg || "#f4f2ee";
    const dark = isColorDark(bg);
    const textClr = style?.text || (dark ? "#f4f4f5" : "#1c1917");
    const subClr = style?.sub || (dark ? "#a1a1aa" : "#6b665d");
    const accentClr = style?.accent || (dark ? "#38bdf8" : "#0071e3");

    const rawText = String(text || "").trim();
    const rawAuthor = String(author || "").trim();
    const displayText = rawText || "寫下你想說的一句話";
    const displayAuthor = rawAuthor || "署名";
    const isPlaceholder = !rawText;

    const CX = 32, CY = 18, CW = 704, CH = 988, CR = 36;
    ctx.save();
    ctx.shadowColor = dark ? "rgba(0,0,0,0.5)" : "rgba(0,0,0,0.18)";
    ctx.shadowBlur = opts.shadowBlur ?? 28;
    ctx.shadowOffsetX = 4;
    ctx.shadowOffsetY = opts.shadowOffsetY ?? 12;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(CX, CY, CW, CH, CR);
    ctx.fill();
    ctx.restore();

    const bgImgEl = opts.bgImageEl || style?.bgImageEl;
    if (bgImgEl && bgImgEl.complete && bgImgEl.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(CX, CY, CW, CH, CR);
      ctx.clip();
      const scale = Math.max(CW / bgImgEl.naturalWidth, CH / bgImgEl.naturalHeight);
      const nw = bgImgEl.naturalWidth * scale;
      const nh = bgImgEl.naturalHeight * scale;
      ctx.drawImage(bgImgEl, CX + (CW - nw) / 2, CY + (CH - nh) / 2, nw, nh);
      ctx.fillStyle = dark ? "rgba(0, 0, 0, 0.52)" : "rgba(255, 255, 255, 0.62)";
      ctx.fillRect(CX, CY, CW, CH);
      ctx.restore();
    }

    ctx.save();
    ctx.font = '700 22px -apple-system, system-ui, sans-serif';
    ctx.fillStyle = isPlaceholder ? subClr : textClr;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("KKNews", CX + 44, CY + 44);
    const kw = ctx.measureText("KKNews").width;
    ctx.beginPath();
    ctx.arc(CX + 44 + kw + 8, CY + 54, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = accentClr;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.font = '600 16px -apple-system, system-ui, "Noto Serif TC", sans-serif';
    ctx.fillStyle = subClr;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText("自動投稿系統", CX + CW - 44, CY + CH - 42);
    ctx.restore();

    const fontSize = computeLayoutFontSize(layout, displayText.length, sScale, opts.baseFontSize);
    const canSeal = showSeal && !isPlaceholder && displayAuthor !== "署名";

    if (layout === "vertical") {
      const colLen = displayText.length > 50 ? 12 : displayText.length > 30 ? 10 : 8;
      const colChars = [];
      for (const p of displayText.split("\n")) {
        const chars = Array.from(p);
        if (!chars.length) { colChars.push([]); continue; }
        for (let i = 0; i < chars.length; i += colLen) colChars.push(chars.slice(i, i + colLen));
      }
      const charSpacing = fontSize * 1.28;
      const colSpacing = fontSize * 1.55;
      const startX = CX + CW / 2 + (colChars.length * colSpacing) / 2;
      const maxColLength = Math.max(...colChars.map(c => c.length), 1);
      const totalH = maxColLength * charSpacing;
      const startY = CY + CH / 2 - totalH / 2;

      ctx.font = `${fontSize}px ${cardFont}`;
      ctx.fillStyle = isPlaceholder ? subClr : textClr;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      colChars.forEach((col, cIdx) => {
        const x = startX - cIdx * colSpacing;
        col.forEach((ch, rIdx) => {
          if (/[，。、；：？！]/.test(ch)) {
            ctx.fillText(ch, x + fontSize * 0.28, startY + rIdx * charSpacing + charSpacing * 0.3);
          } else {
            ctx.fillText(ch, x, startY + rIdx * charSpacing + charSpacing / 2);
          }
        });
      });

      const authorColX = startX - colChars.length * colSpacing;
      const aSize = Math.max(22, Math.round(fontSize * 0.52));
      ctx.font = `${aSize}px ${cardFont}`;
      ctx.fillStyle = subClr;
      const authorChars = Array.from("—" + displayAuthor);
      const authorH = authorChars.length * (aSize * 1.25);
      const aStartY = Math.min(CY + CH - 160 - authorH, startY + totalH - authorH + 20);
      authorChars.forEach((ch, idx) => {
        ctx.fillText(ch, authorColX, aStartY + idx * (aSize * 1.25) + aSize / 2);
      });
      if (canSeal) drawCinnabarSeal(ctx, displayAuthor, authorColX - 21, aStartY + authorH + 16, 42);
      return;
    }

    if (layout === "quote") {
      const contentX = CX + 72, contentW = CW - 144;
      ctx.font = `${fontSize}px ${cardFont}`;
      const qLines = wrapText(ctx, displayText, contentW);
      const qLh = fontSize * 1.44;
      const qTotalH = qLines.length * qLh;
      const qStartY = CY + CH / 2 - qTotalH / 2;

      ctx.save();
      ctx.font = "700 130px Georgia, serif";
      ctx.fillStyle = accentClr;
      ctx.globalAlpha = 0.22;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("“", contentX - 24, qStartY - 84);
      ctx.restore();

      ctx.fillStyle = isPlaceholder ? subClr : textClr;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      qLines.forEach((l, i) => ctx.fillText(l, contentX, qStartY + i * qLh + qLh / 2));

      const divY = qStartY + qTotalH + 24;
      ctx.fillStyle = accentClr;
      ctx.beginPath();
      ctx.roundRect(contentX, divY, 68, 4, 2);
      ctx.fill();

      const asQuote = Math.max(24, Math.round(fontSize * 0.5));
      ctx.font = `600 ${asQuote}px system-ui, "Noto Serif TC", sans-serif`;
      ctx.fillStyle = subClr;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("— " + displayAuthor, contentX, divY + 16);
      if (canSeal) {
        const authW = ctx.measureText("— " + displayAuthor).width;
        drawCinnabarSeal(ctx, displayAuthor, contentX + authW + 18, divY + 8, 38);
      }
      return;
    }

    if (layout === "framed") {
      const FX = CX + 36, FY = CY + 36, FW = CW - 72, FH = CH - 72;
      ctx.save();
      ctx.strokeStyle = subClr;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(FX, FY, FW, FH);
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 1;
      ctx.strokeRect(FX + 8, FY + 8, FW - 16, FH - 16);
      ctx.restore();

      ctx.font = `${fontSize}px ${cardFont}`;
      const fLines = wrapText(ctx, displayText, FW - 80);
      const fLh = fontSize * 1.4;
      const fTotalH = fLines.length * fLh;
      const fStartY = CY + CH / 2 - fTotalH / 2 - 12;

      ctx.fillStyle = isPlaceholder ? subClr : textClr;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      fLines.forEach((l, i) => ctx.fillText(l, CX + CW / 2, fStartY + i * fLh + fLh / 2));

      const fas = Math.max(24, Math.round(fontSize * 0.48));
      ctx.font = `${fas}px ${cardFont}`;
      ctx.fillStyle = subClr;
      ctx.textAlign = "center";
      ctx.fillText(`✦   ${displayAuthor}   ✦`, CX + CW / 2, fStartY + fTotalH + fas * 1.2);
      if (canSeal) drawCinnabarSeal(ctx, displayAuthor, CX + CW / 2 - 21, fStartY + fTotalH + fas * 1.8, 42);
      return;
    }

    if (layout === "poster") {
      ctx.save();
      ctx.fillStyle = accentClr;
      ctx.beginPath();
      ctx.roundRect(CX, CY, 16, CH, [CR, 0, 0, CR]);
      ctx.fill();
      ctx.restore();

      const pX = CX + 64, pY = CY + 130;
      ctx.save();
      ctx.font = "700 15px system-ui, -apple-system, sans-serif";
      const tagText = "✦ KKNEWS · 每日一句";
      const tw = ctx.measureText(tagText).width;
      ctx.fillStyle = accentClr;
      ctx.globalAlpha = 0.15;
      ctx.beginPath();
      ctx.roundRect(pX, pY, tw + 24, 30, 15);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = accentClr;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(tagText, pX + 12, pY + 15);
      ctx.restore();

      ctx.font = `${fontSize}px ${cardFont}`;
      const pLines = wrapText(ctx, displayText, CW - 130);
      const pLh = fontSize * 1.38;
      const pTotalH = pLines.length * pLh;
      const pStartY = CY + CH / 2 - pTotalH / 2 + 10;

      ctx.fillStyle = isPlaceholder ? subClr : textClr;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      pLines.forEach((l, i) => ctx.fillText(l, pX, pStartY + i * pLh + pLh / 2));

      const pas = Math.max(22, Math.round(fontSize * 0.45));
      ctx.save();
      ctx.font = `700 ${pas}px system-ui, -apple-system, sans-serif`;
      const authorStr = "@ " + displayAuthor;
      const aw = ctx.measureText(authorStr).width;
      const aBadgeY = pStartY + pTotalH + 28;
      ctx.fillStyle = isPlaceholder ? subClr : textClr;
      ctx.beginPath();
      ctx.roundRect(pX, aBadgeY, aw + 28, pas + 20, 12);
      ctx.fill();
      ctx.fillStyle = bg;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(authorStr, pX + 14, aBadgeY + (pas + 20) / 2);
      ctx.restore();
      if (canSeal) drawCinnabarSeal(ctx, displayAuthor, pX + aw + 38, aBadgeY + (pas + 20) / 2 - 20, 40);
      return;
    }

    ctx.font = `${fontSize}px ${cardFont}`;
    const lines = wrapText(ctx, displayText, CW - 120);
    const lh = fontSize * 1.38;
    const totalH = lines.length * lh;
    const startY = CY + CH / 2 - totalH / 2 - 10;
    let widest = 0;
    lines.forEach(l => { widest = Math.max(widest, ctx.measureText(l).width); });
    const startX = CX + (CW - widest) / 2;

    ctx.fillStyle = isPlaceholder ? subClr : textClr;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    lines.forEach((l, i) => ctx.fillText(l, startX, startY + lh * i + lh / 2));

    const as = Math.max(24, Math.round(fontSize * 0.48));
    ctx.font = `${as}px ${cardFont}`;
    ctx.textAlign = "right";
    ctx.fillStyle = subClr;
    ctx.fillText("— " + displayAuthor, startX + widest, startY + totalH + as * 1.1);
    if (canSeal) drawCinnabarSeal(ctx, displayAuthor, startX + widest + 16, startY + totalH + as * 0.5, 40);
  }

  global.KKShared = {
    initThemeController,
    b64urlToUint8,
    bufToB64url,
    postJson,
    registerPasskey,
    authenticatePasskey,
    isColorDark,
    drawCinnabarSeal,
    wrapText,
    drawProverbCard,
  };
})(window);
