(() => {
  'use strict';

  /* ========================================================================
     Sabitler ve Depolama Anahtarları
     ======================================================================== */
  const STORAGE_KEYS = {
    API_URL: 'pusula_api_url',
    STATE: 'pusula_state_v1',
    QUEUE: 'pusula_pending_queue_v1'
  };

  const DEFAULT_SETTINGS = {
    stock_budget_try: 50000,
    warrant_budget_try: 5000,
    min_warrant_days: 20,
    max_daily_warrant_loss_try: 1000,
    cooldown_minutes: 15
  };

  const MIN_ALLOWED_WARRANT_DAYS = 20;

  /* ========================================================================
     Güvenlik ve Biçimlendirme Yardımcıları
     ======================================================================== */
  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTRY(value, fractionDigits = 0) {
    const num = Number(value);
    const safe = Number.isFinite(num) ? num : 0;
    return '₺' + safe.toLocaleString('tr-TR', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits
    });
  }

  function formatPrice(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '-';
    return num.toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatScore(score) {
    const num = Number(score);
    if (!Number.isFinite(num)) return '0.00';
    return (num >= 0 ? '+' : '') + num.toFixed(2);
  }

  function formatCountdown(totalSec) {
    const safe = Math.max(0, Math.floor(totalSec));
    const mm = String(Math.floor(safe / 60)).padStart(2, '0');
    const ss = String(safe % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatDateTimeShort(dateInput) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return String(dateInput || '-');
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function parseTimestampMs(raw) {
    if (!raw) return null;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    const str = String(raw).trim();
    if (!str) return null;
    // ISO formatı veya "YYYY-MM-DD HH:mm(:ss)"
    let normalized = str;
    if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(:\d{2})?$/.test(str)) {
      normalized = str.replace(' ', 'T');
    }
    const parsed = Date.parse(normalized);
    return Number.isNaN(parsed) ? null : parsed;
  }

  function getTodayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function isSameDay(rawDate, dayKey) {
    if (!rawDate) return false;
    const s = String(rawDate);
    if (s.startsWith(dayKey)) return true;
    const ms = parseTimestampMs(rawDate);
    if (!ms) return false;
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` === dayKey;
  }

  function generateLogId() {
    const d = new Date();
    const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
    const rand = String(Math.floor(100 + Math.random() * 900));
    return `LOG-${stamp}-${rand}`;
  }

  function isWarrantType(instrumentType) {
    return String(instrumentType || '').toUpperCase().startsWith('VARANT');
  }

  function getExpectedMidPrice(actionItem) {
    const min = Number(actionItem?.limit_min);
    const max = Number(actionItem?.limit_max);
    if (Number.isFinite(min) && Number.isFinite(max) && min > 0 && max > 0) {
      return Number(((min + max) / 2).toFixed(2));
    }
    if (Number.isFinite(min) && min > 0) return min;
    if (Number.isFinite(max) && max > 0) return max;
    return 0;
  }

  function normalizeApiUrl(raw) {
    return String(raw || '').trim();
  }

  function csvCell(value) {
    const s = value === null || value === undefined ? '' : String(value);
    const escaped = s.replace(/"/g, '""');
    return `"${escaped}"`;
  }

  function safeNumber(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  /* ========================================================================
     Mock Veri Üreticisi (api_contract.json ile tam uyumlu)
     ======================================================================== */
  function createMockState() {
    const now = Date.now();
    const minsAgo = (m) => formatDateTimeShort(new Date(now - m * 60 * 1000));
    const isoMinsAgo = (m) => new Date(now - m * 60 * 1000).toISOString();

    return {
      source: 'mock',
      last_sync_at: formatDateTimeShort(new Date(now)),
      settings: { ...DEFAULT_SETTINGS },
      manual_warrant_loss_override: null,
      actions: [
        {
          signal_id: 'SIG-20261223-01',
          created_at: minsAgo(95),
          ticker: 'THYAO',
          instrument_type: 'HISSE',
          raw_action: 'AL',
          action: 'AL',
          limit_min: 310.0,
          limit_max: 313.0,
          stop_price: 298.0,
          days_to_expiry: null,
          news_summary: 'KAP: Yeni filo/iş ilişkisi açıklaması ile kapasite artışı teyit edildi.',
          news_impact: 'YUKSEK',
          confirm_status: 'AKTIF',
          valid_until: 'Seans sonu (18:05)',
          blocked_reason: null
        },
        {
          signal_id: 'SIG-20261223-02',
          created_at: isoMinsAgo(4),
          ticker: 'THIAV',
          instrument_type: 'VARANT_ALIM',
          raw_action: 'BEKLE',
          action: 'BEKLE',
          limit_min: 0.84,
          limit_max: 0.86,
          stop_price: 0.72,
          days_to_expiry: 42,
          news_summary: 'Dayanak varlıkta yüksek oynaklık; haber sonrası sakinleşme bekleniyor.',
          news_impact: 'ORTA',
          confirm_status: 'TEYIT_BEKLIYOR',
          valid_until: 'Bugün 17:30',
          blocked_reason: null
        },
        {
          signal_id: 'SIG-20261223-03',
          created_at: minsAgo(140),
          ticker: 'ASLCV',
          instrument_type: 'VARANT_SATIM',
          raw_action: 'ENGELLENDI',
          action: 'ENGELLENDI',
          limit_min: 0.42,
          limit_max: 0.46,
          stop_price: 0.34,
          days_to_expiry: 11,
          news_summary: 'Vade bitimine 11 gün kaldı; yüksek zaman erimesi (Theta) riski.',
          news_impact: 'DUSUK',
          confirm_status: 'AKTIF',
          valid_until: 'Engellendi',
          blocked_reason: 'Vade kilidi: 11 gün < asgari 20 gün'
        },
        {
          signal_id: 'SIG-20261223-04',
          created_at: minsAgo(70),
          ticker: 'ASELS',
          instrument_type: 'HISSE',
          raw_action: 'AL',
          action: 'AL',
          limit_min: 68.2,
          limit_max: 69.0,
          stop_price: 65.5,
          days_to_expiry: null,
          news_summary: 'KAP: Yurt dışı savunma elektroniği sözleşme güncellemesi.',
          news_impact: 'YUKSEK',
          confirm_status: 'AKTIF',
          valid_until: 'Seans sonu (18:05)',
          blocked_reason: null
        },
        {
          signal_id: 'SIG-20261223-05',
          created_at: minsAgo(55),
          ticker: 'EREGL',
          instrument_type: 'HISSE',
          raw_action: 'SAT/AZALT',
          action: 'SAT/AZALT',
          limit_min: 46.8,
          limit_max: 47.4,
          stop_price: 48.6,
          days_to_expiry: null,
          news_summary: 'Küresel HRC fiyatlarında yatay-zayıf seyir sonrası kademeli risk azaltma.',
          news_impact: 'ORTA',
          confirm_status: 'AKTIF',
          valid_until: 'Bugün 17:45',
          blocked_reason: null
        },
        {
          signal_id: 'SIG-20261223-06',
          created_at: minsAgo(48),
          ticker: 'AKIAV',
          instrument_type: 'VARANT_ALIM',
          raw_action: 'AL',
          action: 'AL',
          limit_min: 1.12,
          limit_max: 1.16,
          stop_price: 0.94,
          days_to_expiry: 34,
          news_summary: 'Bankacılık endeksinde güçlü hacim ve kredi büyümesi bülteni.',
          news_impact: 'YUKSEK',
          confirm_status: 'AKTIF',
          valid_until: 'Bugün 17:15',
          blocked_reason: null
        },
        {
          signal_id: 'SIG-20261223-07',
          created_at: minsAgo(36),
          ticker: 'GARCV',
          instrument_type: 'VARANT_ALIM',
          raw_action: 'AL',
          action: 'AL', // RiskEngine tarafından otomatik ENGELLENDI yapılmalı (14 gün < 20 gün)
          limit_min: 0.58,
          limit_max: 0.62,
          stop_price: 0.45,
          days_to_expiry: 14,
          news_summary: 'Kısa vadeli alım varantı; ham sinyal AL ancak vade kilidi aktif.',
          news_impact: 'ORTA',
          confirm_status: 'AKTIF',
          valid_until: 'Bugün 17:00',
          blocked_reason: null
        }
      ],
      news: [
        {
          news_id: 'NEWS-20261223-06',
          published_at: isoMinsAgo(4), // Canlı 15 dk sakinleşme geri sayımı
          source: 'KAP',
          related_ticker: 'THIAV',
          headline_short: 'Dayanak hissede olağan dışı fiyat/miktar hareketine ilişkin açıklama istendi; ilk 15 dk sakinleşme uygulanıyor.',
          sentiment: 'NOTR',
          sentiment_score: -0.08,
          impact: 'ORTA',
          confirm_status: 'TEYIT_BEKLIYOR'
        },
        {
          news_id: 'NEWS-20261223-01',
          published_at: minsAgo(105),
          source: 'KAP',
          related_ticker: 'THYAO',
          headline_short: 'Yeni filo planlaması ve uluslararası hat kapasite artışı bildirimi yayımlandı.',
          sentiment: 'OLUMLU',
          sentiment_score: 0.72,
          impact: 'YUKSEK',
          confirm_status: 'AKTIF'
        },
        {
          news_id: 'NEWS-20261223-02',
          published_at: minsAgo(82),
          source: 'KAP',
          related_ticker: 'ASELS',
          headline_short: 'Yurt dışı müşteri ile imzalanan savunma elektroniği sözleşmesinde teslimat takvimi öne çekildi.',
          sentiment: 'OLUMLU',
          sentiment_score: 0.81,
          impact: 'YUKSEK',
          confirm_status: 'AKTIF'
        },
        {
          news_id: 'NEWS-20261223-03',
          published_at: minsAgo(64),
          source: 'Piyasa',
          related_ticker: 'AKIAV',
          headline_short: 'Bankacılık sektöründe haftalık ticari kredi büyümesi beklentilerin hafif üzerinde açıklandı.',
          sentiment: 'OLUMLU',
          sentiment_score: 0.56,
          impact: 'YUKSEK',
          confirm_status: 'AKTIF'
        },
        {
          news_id: 'NEWS-20261223-04',
          published_at: minsAgo(58),
          source: 'Piyasa',
          related_ticker: 'EREGL',
          headline_short: 'Asya yassı çelik (HRC) kontratlarında kararsız seyir ve marj baskısı notu paylaşıldı.',
          sentiment: 'OLUMSUZ',
          sentiment_score: -0.44,
          impact: 'ORTA',
          confirm_status: 'AKTIF'
        },
        {
          news_id: 'NEWS-20261223-05',
          published_at: minsAgo(150),
          source: 'Bülten',
          related_ticker: 'ASLCV',
          headline_short: 'Kısa vadeli varantlarda yüksek Theta (zaman erimesi) uyarısı yinelendi.',
          sentiment: 'OLUMSUZ',
          sentiment_score: -0.61,
          impact: 'DUSUK',
          confirm_status: 'AKTIF'
        }
      ],
      logs: [
        {
          log_id: 'LOG-20261223-01',
          signal_id: 'SIG-20261223-01',
          decision: 'UYGULADIM',
          executed_price: 311.5,
          executed_qty: 10,
          commission_try: 4.5,
          note: 'Örnek kayıt - İşCep manuel limit emir uygulandı',
          logged_at: minsAgo(78),
          ticker: 'THYAO',
          instrument_type: 'HISSE',
          action: 'AL',
          expected_price: 311.5,
          slippage_try: 0,
          realized_pnl_try: 0,
          riches_synced: 'BEKLEMEDE_MOCK'
        }
      ]
    };
  }

  /* ========================================================================
     RiskEngine — Vade Kilidi, Zarar Limiti ve Haber Sakinleşme Kuralı
     ======================================================================== */
  const RiskEngine = {
    getEffectiveSettings(settings) {
      const merged = { ...DEFAULT_SETTINGS, ...(settings || {}) };
      const requestedMinDays = safeNumber(merged.min_warrant_days, MIN_ALLOWED_WARRANT_DAYS);
      return {
        stock_budget_try: Math.max(0, safeNumber(merged.stock_budget_try, DEFAULT_SETTINGS.stock_budget_try)),
        warrant_budget_try: Math.max(0, safeNumber(merged.warrant_budget_try, DEFAULT_SETTINGS.warrant_budget_try)),
        min_warrant_days: Math.max(MIN_ALLOWED_WARRANT_DAYS, Math.floor(requestedMinDays)),
        max_daily_warrant_loss_try: Math.max(0, safeNumber(merged.max_daily_warrant_loss_try, DEFAULT_SETTINGS.max_daily_warrant_loss_try)),
        cooldown_minutes: Math.max(1, Math.floor(safeNumber(merged.cooldown_minutes, DEFAULT_SETTINGS.cooldown_minutes)))
      };
    },

    computeCooldownRemainingSec(item, cooldownMinutes, nowMs = Date.now()) {
      const cooldownSec = Math.max(1, cooldownMinutes) * 60;
      const timestamp = item?.published_at || item?.created_at;
      const tsMs = parseTimestampMs(timestamp);

      // Sunucu doğrudan kalan saniye gönderdiyse ve lokal zaman damgasından hesaplanamıyorsa
      const serverRem = safeNumber(item?.cooldown_remaining_sec, NaN);
      const serverAtMs = safeNumber(item?._fetched_at_ms, NaN);
      let remainingByServer = 0;
      if (Number.isFinite(serverRem) && serverRem > 0 && Number.isFinite(serverAtMs)) {
        const elapsed = (nowMs - serverAtMs) / 1000;
        remainingByServer = Math.max(0, Math.ceil(serverRem - elapsed));
      }

      let remainingByTime = 0;
      if (tsMs) {
        const elapsedSec = (nowMs - tsMs) / 1000;
        if (elapsedSec >= -300 && elapsedSec < cooldownSec) {
          remainingByTime = Math.max(0, Math.ceil(cooldownSec - Math.max(0, elapsedSec)));
        }
      }

      return Math.max(remainingByTime, remainingByServer);
    },

    computeBudgetMetrics(state) {
      const settings = this.getEffectiveSettings(state.settings);
      const todayKey = getTodayKey();

      let stockUsed = 0;
      let warrantUsed = 0;
      let logDailyWarrantLoss = 0;

      (state.logs || []).forEach((log) => {
        if (log.decision !== 'UYGULADIM') return;
        const notional = Math.max(0, safeNumber(log.executed_price, 0) * safeNumber(log.executed_qty, 0));
        const comm = Math.max(0, safeNumber(log.commission_try, 0));
        const total = notional + comm;

        if (isWarrantType(log.instrument_type)) {
          if (log.action !== 'SAT/AZALT') {
            warrantUsed += total;
          }
          const pnl = safeNumber(log.realized_pnl_try, 0);
          if (pnl < 0 && isSameDay(log.logged_at, todayKey)) {
            logDailyWarrantLoss += Math.abs(pnl);
          }
        } else {
          if (log.action !== 'SAT/AZALT') {
            stockUsed += total;
          }
        }
      });

      const hasManualOverride =
        state.manual_warrant_loss_override !== null &&
        state.manual_warrant_loss_override !== undefined &&
        Number.isFinite(Number(state.manual_warrant_loss_override));

      const dailyWarrantLoss = hasManualOverride
        ? Math.max(0, Number(state.manual_warrant_loss_override))
        : Math.max(0, logDailyWarrantLoss);

      const stockRemaining = Math.max(0, settings.stock_budget_try - stockUsed);
      const warrantRemaining = Math.max(0, settings.warrant_budget_try - warrantUsed);

      const stockPct = settings.stock_budget_try > 0
        ? Math.min(100, Math.round((stockUsed / settings.stock_budget_try) * 100))
        : 0;
      const warrantPct = settings.warrant_budget_try > 0
        ? Math.min(100, Math.round((warrantUsed / settings.warrant_budget_try) * 100))
        : 0;

      const lossLimit = settings.max_daily_warrant_loss_try;
      const lossPct = lossLimit > 0
        ? Math.min(100, Math.round((dailyWarrantLoss / lossLimit) * 100))
        : 0;
      const warrantLossLimitReached = lossLimit > 0 ? dailyWarrantLoss >= lossLimit : false;

      return {
        stockTotal: settings.stock_budget_try,
        stockUsed,
        stockRemaining,
        stockPct,
        warrantTotal: settings.warrant_budget_try,
        warrantUsed,
        warrantRemaining,
        warrantPct,
        logDailyWarrantLoss,
        hasManualOverride,
        dailyWarrantLoss,
        lossLimit,
        lossPct,
        warrantLossLimitReached
      };
    },

    evaluateAction(rawActionItem, state, metrics, nowMs = Date.now()) {
      const settings = this.getEffectiveSettings(state.settings);
      const item = { ...rawActionItem };
      const instrumentType = String(item.instrument_type || 'HISSE').toUpperCase();
      const rawAction = String(item.raw_action || item.action || 'BEKLE').toUpperCase();
      const isWarrant = isWarrantType(instrumentType);
      const days = item.days_to_expiry === null || item.days_to_expiry === undefined || item.days_to_expiry === ''
        ? null
        : Number(item.days_to_expiry);

      let effectiveAction = rawAction;
      let expiryLocked = false;
      const lockReasons = [];

      // 1) Varant vade kilidi: asgari 20 gün (veya ayar daha yüksekse o değer)
      if (isWarrant && days !== null && Number.isFinite(days) && days < settings.min_warrant_days) {
        if (rawAction === 'AL' || rawAction === 'ENGELLENDI') {
          effectiveAction = 'ENGELLENDI';
          expiryLocked = true;
          lockReasons.push(`Vade kilidi: ${days} gün kaldı (asgari ${settings.min_warrant_days} gün gerekli)`);
        }
      }

      if (effectiveAction === 'ENGELLENDI' && lockReasons.length === 0) {
        lockReasons.push(item.blocked_reason || 'Risk kuralları gereği işlem engellendi');
      }

      // 2) Haber sakinleşme / teyit bekliyor kuralı
      const cooldownRemainingSec = this.computeCooldownRemainingSec(item, settings.cooldown_minutes, nowMs);
      const isAwaitingConfirm = String(item.confirm_status || '').toUpperCase() === 'TEYIT_BEKLIYOR';
      const inCooldown = cooldownRemainingSec > 0 || isAwaitingConfirm;

      if (inCooldown) {
        if (cooldownRemainingSec > 0) {
          lockReasons.push(`Haber sakinleşme süresi aktif (${formatCountdown(cooldownRemainingSec)} kaldı)`);
        } else {
          lockReasons.push(`Teyit bekliyor (${settings.cooldown_minutes} dk sakinleşme kuralı)`);
        }
      }

      // 3) Günlük varant zarar limiti aşımı
      const hiddenByLossLimit = Boolean(
        metrics?.warrantLossLimitReached && isWarrant && (rawAction === 'AL' || effectiveAction === 'AL')
      );

      const canExecute = effectiveAction !== 'ENGELLENDI' && !inCooldown && !hiddenByLossLimit;

      return {
        ...item,
        instrument_type: instrumentType,
        raw_action: rawAction,
        action: effectiveAction,
        days_to_expiry: days,
        isWarrant,
        expiryLocked,
        inCooldown,
        isAwaitingConfirm,
        cooldownRemainingSec,
        hiddenByLossLimit,
        canExecute,
        lockReasons,
        autoBlockedFromBuy: rawAction === 'AL' && effectiveAction === 'ENGELLENDI' && expiryLocked
      };
    },

    evaluateNews(rawNewsItem, state, nowMs = Date.now()) {
      const settings = this.getEffectiveSettings(state.settings);
      const cooldownRemainingSec = this.computeCooldownRemainingSec(rawNewsItem, settings.cooldown_minutes, nowMs);
      const isAwaitingConfirm = String(rawNewsItem.confirm_status || '').toUpperCase() === 'TEYIT_BEKLIYOR';
      return {
        ...rawNewsItem,
        cooldownRemainingSec,
        inCooldown: cooldownRemainingSec > 0 || isAwaitingConfirm,
        isAwaitingConfirm
      };
    }
  };

  /* ========================================================================
     Veri Servisi — Tek API_URL Soyutlaması (Mock + localStorage / Canlı GAS)
     ======================================================================== */
  const DataService = {
    getApiUrl() {
      try {
        return normalizeApiUrl(localStorage.getItem(STORAGE_KEYS.API_URL));
      } catch {
        return '';
      }
    },

    setApiUrl(url) {
      const clean = normalizeApiUrl(url);
      if (clean) {
        localStorage.setItem(STORAGE_KEYS.API_URL, clean);
      } else {
        localStorage.removeItem(STORAGE_KEYS.API_URL);
      }
      return clean;
    },

    isLiveMode() {
      return Boolean(this.getApiUrl());
    },

    loadLocalState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.STATE);
        if (!raw) {
          const mock = createMockState();
          this.saveLocalState(mock);
          return mock;
        }
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('Geçersiz yerel durum');
        }
        return {
          source: parsed.source || 'mock',
          last_sync_at: parsed.last_sync_at || formatDateTimeShort(new Date()),
          settings: RiskEngine.getEffectiveSettings(parsed.settings),
          manual_warrant_loss_override:
            parsed.manual_warrant_loss_override === undefined ? null : parsed.manual_warrant_loss_override,
          actions: Array.isArray(parsed.actions) ? parsed.actions : [],
          news: Array.isArray(parsed.news) ? parsed.news : [],
          logs: Array.isArray(parsed.logs) ? parsed.logs : []
        };
      } catch {
        const mock = createMockState();
        this.saveLocalState(mock);
        return mock;
      }
    },

    saveLocalState(state) {
      try {
        localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(state));
      } catch (err) {
        console.warn('localStorage yazılamadı:', err);
      }
    },

    getPendingQueue() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.QUEUE);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
      } catch {
        return [];
      }
    },

    savePendingQueue(queue) {
      try {
        localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(queue));
      } catch (err) {
        console.warn('Kuyruk yazılamadı:', err);
      }
    },

    enqueueRequest(requestBody) {
      const queue = this.getPendingQueue();
      queue.push({
        id: 'Q-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
        created_at: new Date().toISOString(),
        body: requestBody
      });
      this.savePendingQueue(queue);
      return queue.length;
    },

    async fetchAllFromRemote(apiUrl) {
      const separator = apiUrl.includes('?') ? '&' : '?';
      const endpoint = `${apiUrl}${separator}resource=all&_t=${Date.now()}`;
      const res = await fetch(endpoint, {
        method: 'GET',
        cache: 'no-store'
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} hatası`);
      }
      const data = await res.json();
      if (!data || data.ok === false) {
        throw new Error(data?.error || 'Sunucu olumsuz yanıt döndürdü');
      }
      const fetchedAtMs = Date.now();
      return {
        source: 'sheets',
        last_sync_at: data.server_time || formatDateTimeShort(new Date(fetchedAtMs)),
        settings: RiskEngine.getEffectiveSettings(data.settings),
        actions: (Array.isArray(data.actions) ? data.actions : []).map((a) => ({
          ...a,
          _fetched_at_ms: fetchedAtMs
        })),
        news: (Array.isArray(data.news) ? data.news : []).map((n) => ({
          ...n,
          _fetched_at_ms: fetchedAtMs
        })),
        logs: Array.isArray(data.logs) ? data.logs : [],
        metrics: data.metrics || null
      };
    },

    async postToRemote(apiUrl, bodyObj) {
      // Apps Script CORS preflight önlemek için text/plain;charset=utf-8
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify(bodyObj)
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} hatası`);
      }
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        return { ok: true, raw: text };
      }
    },

    async pingRemote(apiUrl) {
      try {
        const result = await this.postToRemote(apiUrl, { type: 'ping' });
        if (result && result.ok === false) {
          throw new Error(result.error || 'Ping reddedildi');
        }
        return { ok: true, data: result };
      } catch (postErr) {
        // Bazı dağıtımlarda POST ping yerine GET health/all ile doğrulama
        const separator = apiUrl.includes('?') ? '&' : '?';
        const res = await fetch(`${apiUrl}${separator}resource=health&_t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store'
        });
        if (!res.ok) throw postErr;
        const data = await res.json();
        return { ok: Boolean(data?.ok !== false), data };
      }
    },

    async syncPendingQueue() {
      const apiUrl = this.getApiUrl();
      if (!apiUrl) return { synced: 0, remaining: this.getPendingQueue().length };
      const queue = this.getPendingQueue();
      if (queue.length === 0) return { synced: 0, remaining: 0 };

      const remaining = [];
      let synced = 0;

      for (const item of queue) {
        try {
          const resp = await this.postToRemote(apiUrl, item.body);
          if (resp && resp.ok === false) {
            throw new Error(resp.error || 'Senkron reddedildi');
          }
          synced++;
        } catch {
          remaining.push(item);
        }
      }
      this.savePendingQueue(remaining);
      return { synced, remaining: remaining.length };
    }
  };

  /* ========================================================================
     Uygulama Durumu
     ======================================================================== */
  const appState = {
    data: DataService.loadLocalState(),
    activeTab: 'actions',
    actionFilter: 'ALL',
    logFilter: 'ALL',
    modalSignalId: null,
    isRefreshing: false,
    countdownTimerId: null
  };

  /* ========================================================================
     DOM Referansları
     ======================================================================== */
  const el = (id) => document.getElementById(id);

  function showToast(message, variant = 'info') {
    const container = el('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast is-${variant}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 3400);
  }

  /* ========================================================================
     Render Yardımcıları
     ======================================================================== */
  function getActionBadgeClass(action) {
    switch (action) {
      case 'AL': return 'badge-al';
      case 'SAT/AZALT': return 'badge-sat';
      case 'ENGELLENDI': return 'badge-engellendi';
      default: return 'badge-bekle';
    }
  }

  function getImpactBadgeClass(impact) {
    switch (String(impact || '').toUpperCase()) {
      case 'YUKSEK': return 'badge-impact-yuksek';
      case 'ORTA': return 'badge-impact-orta';
      default: return 'badge-impact-dusuk';
    }
  }

  function getImpactLabel(impact) {
    switch (String(impact || '').toUpperCase()) {
      case 'YUKSEK': return 'YÜKSEK ETKİ';
      case 'ORTA': return 'ORTA ETKİ';
      default: return 'DÜŞÜK ETKİ';
    }
  }

  function getSentimentMeta(sentiment) {
    const key = String(sentiment || 'NOTR').toUpperCase();
    if (key === 'OLUMLU') return { cls: 'badge-sentiment-olumlu', label: 'OLUMLU' };
    if (key === 'OLUMSUZ') return { cls: 'badge-sentiment-olumsuz', label: 'OLUMSUZ' };
    return { cls: 'badge-sentiment-notr', label: 'NÖTR' };
  }

  function getRichesBadge(log) {
    if (log.decision !== 'UYGULADIM') {
      return { cls: 'badge-muted', text: 'Gönderilmez (Pas)' };
    }
    if (isWarrantType(log.instrument_type)) {
      return { cls: 'badge-muted', text: 'Gönderilmez (Varant)' };
    }
    if (log.riches_synced === 'SYNCED') {
      return { cls: 'badge-synced', text: 'Riche$: Kısa Vade Fırsat ✓' };
    }
    if (log.riches_synced === 'HATA') {
      return { cls: 'badge-sat', text: 'Riche$: Aktarım Hatası' };
    }
    if (log.riches_synced === 'BEKLEMEDE_MOCK') {
      return { cls: 'badge-info', text: 'Riche$: Kısa Vade Fırsat (Mock)' };
    }
    return { cls: 'badge-info', text: 'Riche$: Kısa Vade Fırsat' };
  }

  function renderHeader() {
    const isLive = DataService.isLiveMode() && appState.data.source === 'sheets';
    const badge = el('sourceBadgeBtn');
    const badgeLabel = el('sourceBadgeLabel');
    const apiChip = el('apiModeChip');

    if (DataService.isLiveMode()) {
      badge.className = `source-badge ${isLive ? 'is-live' : 'is-mock'}`;
      badgeLabel.textContent = isLive ? 'Canlı Sheets' : 'Sheets (Önbellek)';
      if (apiChip) {
        apiChip.textContent = isLive ? 'Canlı Bağlı' : 'Bağlantı Bekliyor';
        apiChip.className = `chip ${isLive ? 'chip-live' : 'chip-warning'}`;
      }
    } else {
      badge.className = 'source-badge is-mock';
      badgeLabel.textContent = 'Mock Mod';
      if (apiChip) {
        apiChip.textContent = 'Mock Mod';
        apiChip.className = 'chip chip-warning';
      }
    }

    el('lastSyncText').textContent = `Son güncelleme: ${appState.data.last_sync_at || '-'}`;

    const pendingCount = DataService.getPendingQueue().length;
    const pendingBtn = el('pendingQueueBtn');
    if (pendingCount > 0) {
      pendingBtn.classList.remove('hidden');
      el('pendingQueueCount').textContent = String(pendingCount);
    } else {
      pendingBtn.classList.add('hidden');
    }
  }

  function renderBudgetBar(metrics) {
    el('stockTotalVal').textContent = formatTRY(metrics.stockTotal);
    el('stockUsedVal').textContent = formatTRY(metrics.stockUsed);
    el('stockRemainingVal').textContent = formatTRY(metrics.stockRemaining);
    el('stockBudgetPct').textContent = `%${metrics.stockPct}`;
    el('stockProgressFill').style.width = `${metrics.stockPct}%`;
    el('stockProgressAria').setAttribute('aria-valuenow', String(metrics.stockPct));

    el('warrantTotalVal').textContent = formatTRY(metrics.warrantTotal);
    el('warrantUsedVal').textContent = formatTRY(metrics.warrantUsed);
    el('warrantRemainingVal').textContent = formatTRY(metrics.warrantRemaining);
    el('warrantBudgetPct').textContent = `%${metrics.warrantPct}`;
    el('warrantProgressFill').style.width = `${metrics.warrantPct}%`;
    el('warrantProgressAria').setAttribute('aria-valuenow', String(metrics.warrantPct));

    el('warrantLossVal').textContent = `${formatTRY(metrics.dailyWarrantLoss)} / ${formatTRY(metrics.lossLimit)}`;
    el('warrantLossFill').style.width = `${metrics.lossPct}%`;
    el('warrantLossAria').setAttribute('aria-valuenow', String(metrics.lossPct));
    el('warrantLossFill').classList.toggle('is-danger', metrics.warrantLossLimitReached || metrics.lossPct >= 80);

    el('warrantBudgetBox').classList.toggle('is-locked', metrics.warrantLossLimitReached);
    el('warrantLossLockBanner').classList.toggle('hidden', !metrics.warrantLossLimitReached);
  }

  function renderActions(metrics, nowMs = Date.now()) {
    const settings = RiskEngine.getEffectiveSettings(appState.data.settings);
    const evaluated = (appState.data.actions || []).map((a) =>
      RiskEngine.evaluateAction(a, appState.data, metrics, nowMs)
    );

    const hiddenByLossItems = evaluated.filter((a) => a.hiddenByLossLimit);
    const visibleAll = evaluated.filter((a) => !a.hiddenByLossLimit);

    // Kilit uyarı bandı
    const lockBand = el('actionsLossLockBand');
    if (metrics.warrantLossLimitReached) {
      lockBand.classList.remove('hidden');
      const hiddenNames = hiddenByLossItems.map((x) => x.ticker).join(', ');
      el('actionsLossLockText').textContent =
        `Günlük varant zararı ${formatTRY(metrics.dailyWarrantLoss)} (limit: ${formatTRY(metrics.lossLimit)}). ` +
        (hiddenByLossItems.length > 0
          ? `${hiddenByLossItems.length} yeni varant AL sinyali gizlendi (${hiddenNames}).`
          : 'Yeni varant AL sinyalleri devre dışıdır.');
    } else {
      lockBand.classList.add('hidden');
    }

    // Filtreleme
    const filtered = visibleAll.filter((item) => {
      if (appState.actionFilter === 'HISSE') return !item.isWarrant;
      if (appState.actionFilter === 'VARANT') return item.isWarrant;
      if (appState.actionFilter === 'YUKSEK') return String(item.news_impact).toUpperCase() === 'YUKSEK';
      return true;
    });

    el('tabCountActions').textContent = String(visibleAll.length);
    el('actionsSummaryText').textContent =
      hiddenByLossItems.length > 0
        ? `${filtered.length} gösteriliyor • ${hiddenByLossItems.length} kilitli gizli`
        : `${filtered.length} sinyal`;

    const grid = el('actionsGrid');
    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <strong>Bu filtrede gösterilecek sinyal yok</strong>
          <span>Filtreyi değiştirebilir veya Bütçe &amp; Kilitler sekmesinden risk durumunu kontrol edebilirsiniz.</span>
        </div>
      `;
      return { evaluated, hiddenByLossCount: hiddenByLossItems.length };
    }

    grid.innerHTML = filtered.map((item) => {
      const cardClasses = [
        'action-card',
        item.action === 'ENGELLENDI' ? 'is-blocked' : '',
        item.inCooldown ? 'is-cooldown' : ''
      ].filter(Boolean).join(' ');

      const cooldownLabel = item.cooldownRemainingSec > 0
        ? `TEYİT BEKLİYOR (${settings.cooldown_minutes} dk) • ${formatCountdown(item.cooldownRemainingSec)}`
        : `TEYİT BEKLİYOR (${settings.cooldown_minutes} dk)`;

      const warrantSection = item.isWarrant ? `
        <div class="warrant-meta-box ${item.days_to_expiry !== null && item.days_to_expiry < settings.min_warrant_days ? 'is-danger' : ''}">
          <div class="warrant-meta-top">
            <span class="tabular">Kalan Vade: ${item.days_to_expiry !== null ? escapeHtml(item.days_to_expiry) + ' gün' : 'Bilinmiyor'}</span>
            <span>Asgari: ${escapeHtml(settings.min_warrant_days)} gün</span>
          </div>
          <span class="theta-warning">
            ⚠ Zaman Erimesi (Theta) Uyarısı: ${
              item.days_to_expiry !== null && item.days_to_expiry < settings.min_warrant_days
                ? 'Vade kilidi altında! Yüksek zaman erimesi nedeniyle AL sinyali otomatik ENGELLENDİ.'
                : 'Varantlar gün geçtikçe değer kaybedebilir; sadece kısa vadeli ve sınırlı bütçeyle değerlendirin.'
            }
          </span>
        </div>
      ` : '';

      const lockNoteHtml = item.action === 'ENGELLENDI'
        ? `<div class="card-lock-note is-blocked"><span>🔒 ${escapeHtml(item.lockReasons[0] || 'Risk kilidi aktif')}</span></div>`
        : item.inCooldown
          ? `<div class="card-lock-note is-cooldown">
               <span>⏳ Haber sakinleşme kuralı aktif — Uyguladım geçici olarak kilitli.</span>
               <strong class="tabular" data-countdown-target="action" data-signal-id="${escapeHtml(item.signal_id)}">${item.cooldownRemainingSec > 0 ? formatCountdown(item.cooldownRemainingSec) : 'TEYİT'}</strong>
             </div>`
          : '';

      const executeBtnLabel = item.action === 'ENGELLENDI'
        ? 'Kilitli (Engellendi)'
        : item.inCooldown
          ? 'Sakinleşme Bekleniyor'
          : 'Uyguladım (Logla)';

      return `
        <article class="${cardClasses}" data-signal-id="${escapeHtml(item.signal_id)}">
          <div class="card-top">
            <div class="card-identity">
              <div class="ticker-row">
                <span class="ticker-code">${escapeHtml(item.ticker)}</span>
                <span class="instrument-badge ${item.isWarrant ? 'inst-varant' : 'inst-hisse'}">${escapeHtml(item.instrument_type)}</span>
              </div>
              <span class="signal-id-text tabular">${escapeHtml(item.signal_id)} • ${escapeHtml(formatDateTimeShort(item.created_at))}</span>
            </div>

            <div class="action-badge-wrap">
              <span class="badge badge-action-lg ${getActionBadgeClass(item.action)}">${escapeHtml(item.action)}</span>
              ${item.inCooldown ? `<span class="badge badge-cooldown" data-cooldown-badge="action" data-signal-id="${escapeHtml(item.signal_id)}">${escapeHtml(cooldownLabel)}</span>` : ''}
            </div>
          </div>

          <div class="card-levels">
            <div class="level-box">
              <span class="level-label">Limit Fiyat Aralığı</span>
              <strong class="level-value tabular">${escapeHtml(formatPrice(item.limit_min))} – ${escapeHtml(formatPrice(item.limit_max))} ₺</strong>
            </div>
            <div class="level-box">
              <span class="level-label">Stop Seviyesi</span>
              <strong class="level-value is-stop tabular">${escapeHtml(formatPrice(item.stop_price))} ₺</strong>
            </div>
          </div>

          ${warrantSection}

          <div class="card-news">
            <p class="card-news-text">${escapeHtml(item.news_summary)}</p>
            <span class="badge ${getImpactBadgeClass(item.news_impact)}">${escapeHtml(getImpactLabel(item.news_impact))}</span>
          </div>

          ${lockNoteHtml}

          <div class="card-validity">
            <span>Geçerlilik: <strong>${escapeHtml(item.valid_until || '-')}</strong></span>
            ${item.autoBlockedFromBuy ? `<span class="tabular" style="color: var(--blocked-fg);">Ham: AL → Oto: ENGELLENDİ</span>` : ''}
          </div>

          <div class="card-actions-row">
            <button type="button" class="btn btn-primary" data-cmd="execute" data-signal-id="${escapeHtml(item.signal_id)}" ${item.canExecute ? '' : 'disabled'}>
              ${escapeHtml(executeBtnLabel)}
            </button>
            <button type="button" class="btn btn-secondary" data-cmd="skip" data-signal-id="${escapeHtml(item.signal_id)}">
              Pas Geçtim
            </button>
            <button type="button" class="btn btn-outline" data-cmd="detail" data-signal-id="${escapeHtml(item.signal_id)}">
              Detayı Aç
            </button>
          </div>
        </article>
      `;
    }).join('');

    return { evaluated, hiddenByLossCount: hiddenByLossItems.length };
  }

  function renderNews(nowMs = Date.now()) {
    const settings = RiskEngine.getEffectiveSettings(appState.data.settings);
    const items = (appState.data.news || []).map((n) =>
      RiskEngine.evaluateNews(n, appState.data, nowMs)
    );

    el('newsCooldownRuleLabel').textContent = String(settings.cooldown_minutes);
    el('tabCountNews').textContent = String(items.length);
    el('newsSummaryText').textContent = `${items.length} haber`;

    const list = el('newsList');
    if (items.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          <strong>Haber akışı boş</strong>
          <span>Yeni KAP veya piyasa haberleri eklendiğinde burada listelenir.</span>
        </div>
      `;
      return items;
    }

    list.innerHTML = items.map((item) => {
      const sent = getSentimentMeta(item.sentiment);
      const scoreText = formatScore(item.sentiment_score);
      const cooldownBadge = item.inCooldown
        ? `<span class="badge badge-cooldown" data-cooldown-badge="news" data-news-id="${escapeHtml(item.news_id)}">TEYİT BEKLİYOR (${escapeHtml(settings.cooldown_minutes)} dk)${item.cooldownRemainingSec > 0 ? ' • ' + formatCountdown(item.cooldownRemainingSec) : ''}</span>`
        : '';

      return `
        <article class="news-card ${item.inCooldown ? 'is-cooldown' : ''}" data-news-id="${escapeHtml(item.news_id)}">
          <div class="news-meta-row">
            <div class="news-meta-left">
              <span class="news-source">${escapeHtml(item.source || 'KAP')}</span>
              <span class="news-ticker">${escapeHtml(item.related_ticker || 'GENEL')}</span>
              <span class="news-time tabular">${escapeHtml(formatDateTimeShort(item.published_at))}</span>
            </div>
            <div class="news-badges">
              <span class="badge ${sent.cls} tabular">${escapeHtml(sent.label)} (${escapeHtml(scoreText)})</span>
              <span class="badge ${getImpactBadgeClass(item.impact)}">${escapeHtml(getImpactLabel(item.impact))}</span>
              ${cooldownBadge}
            </div>
          </div>
          <p class="news-headline">${escapeHtml(item.headline_short)}</p>
        </article>
      `;
    }).join('');

    return items;
  }

  function renderBudgetAndLocks(metrics, evaluatedActions, evaluatedNews) {
    const settings = RiskEngine.getEffectiveSettings(appState.data.settings);
    const expiryLockedCount = evaluatedActions.filter((a) => a.expiryLocked).length;
    const cooldownCount =
      evaluatedActions.filter((a) => a.inCooldown).length +
      evaluatedNews.filter((n) => n.inCooldown).length;
    const hiddenWarrantBuyCount = evaluatedActions.filter((a) => a.hiddenByLossLimit).length;

    const cards = [
      {
        title: 'Varant Vade Kilidi',
        status: expiryLockedCount > 0 ? 'status-danger' : 'status-ok',
        badgeCls: expiryLockedCount > 0 ? 'badge-engellendi' : 'badge-synced',
        badgeText: `${expiryLockedCount} ENGELLİ`,
        desc: `Asgari vade eşiği: ${settings.min_warrant_days} gün. Bu sürenin altındaki varant AL sinyalleri otomatik ENGELLENDI yapılır.`
      },
      {
        title: 'Günlük Varant Zarar Limiti',
        status: metrics.warrantLossLimitReached ? 'status-danger' : metrics.lossPct >= 60 ? 'status-warn' : 'status-ok',
        badgeCls: metrics.warrantLossLimitReached ? 'badge-engellendi' : metrics.lossPct >= 60 ? 'badge-bekle' : 'badge-synced',
        badgeText: metrics.warrantLossLimitReached ? 'LİMİT AŞILDI' : 'AKTİF / GÜVENLİ',
        desc: `${formatTRY(metrics.dailyWarrantLoss)} / ${formatTRY(metrics.lossLimit)}. ${hiddenWarrantBuyCount > 0 ? `${hiddenWarrantBuyCount} yeni varant AL sinyali gizlendi.` : 'Yeni varant AL sinyalleri limit dahilinde.'}`
      },
      {
        title: 'Haber Sakinleşme Kuralı',
        status: cooldownCount > 0 ? 'status-warn' : 'status-ok',
        badgeCls: cooldownCount > 0 ? 'badge-cooldown' : 'badge-synced',
        badgeText: cooldownCount > 0 ? `${cooldownCount} TEYİT BEKLİYOR` : 'TEMİZ',
        desc: `Süre: ${settings.cooldown_minutes} dk. Yeni veya teyit bekleyen sinyallerde Uyguladım butonu kilitli kalır.`
      },
      {
        title: 'Manuel Emir & Riche$ Sınırı',
        status: 'status-ok',
        badgeCls: 'badge-info',
        badgeText: 'API YOK / MANUEL',
        desc: 'Aracı kurum API bağlantısı yoktur. Yalnızca uygulanan HISSE işlemleri Riche$ "Kısa Vade Fırsat" olarak işaretlenir.'
      }
    ];

    el('locksStatusGrid').innerHTML = cards.map((c) => `
      <article class="lock-status-card ${c.status}">
        <div class="lock-status-head">
          <span class="lock-status-title">${escapeHtml(c.title)}</span>
          <span class="badge ${c.badgeCls}">${escapeHtml(c.badgeText)}</span>
        </div>
        <p class="lock-status-desc">${escapeHtml(c.desc)}</p>
      </article>
    `).join('');

    // Form alanlarını mevcut değerlerle doldur (odakta değilse)
    const activeEl = document.activeElement;
    if (activeEl !== el('inputStockBudget')) el('inputStockBudget').value = settings.stock_budget_try;
    if (activeEl !== el('inputWarrantBudget')) el('inputWarrantBudget').value = settings.warrant_budget_try;
    if (activeEl !== el('inputMaxWarrantLoss')) el('inputMaxWarrantLoss').value = settings.max_daily_warrant_loss_try;
    if (activeEl !== el('inputMinWarrantDays')) el('inputMinWarrantDays').value = settings.min_warrant_days;
    if (activeEl !== el('inputCooldownMinutes')) el('inputCooldownMinutes').value = settings.cooldown_minutes;
    if (activeEl !== el('inputManualWarrantLoss')) el('inputManualWarrantLoss').value = metrics.dailyWarrantLoss;
    if (activeEl !== el('inputApiUrl')) el('inputApiUrl').value = DataService.getApiUrl();

    el('lossCalcBreakdown').textContent = metrics.hasManualOverride
      ? `Log kaynaklı zarar: ${formatTRY(metrics.logDailyWarrantLoss)} • Manuel override aktif: ${formatTRY(metrics.dailyWarrantLoss)}`
      : `Log kaynaklı zarar: ${formatTRY(metrics.logDailyWarrantLoss)} • Manuel override: kapalı`;
  }

  function renderLogs() {
    const allLogs = [...(appState.data.logs || [])].sort((a, b) => {
      const ta = parseTimestampMs(a.logged_at) || 0;
      const tb = parseTimestampMs(b.logged_at) || 0;
      return tb - ta;
    });

    const filtered = allLogs.filter((l) => {
      if (appState.logFilter === 'ALL') return true;
      return l.decision === appState.logFilter;
    });

    el('tabCountLogs').textContent = String(allLogs.length);

    const appliedCount = allLogs.filter((l) => l.decision === 'UYGULADIM').length;
    const skippedCount = allLogs.filter((l) => l.decision === 'PAS_GECTIM').length;
    const totalCommission = allLogs.reduce((acc, l) => acc + Math.max(0, safeNumber(l.commission_try, 0)), 0);
    const totalRealizedPnl = allLogs.reduce((acc, l) => acc + safeNumber(l.realized_pnl_try, 0), 0);

    el('logsSummaryStrip').innerHTML = `
      <div class="summary-tile">
        <span class="label">Uyguladım</span>
        <strong class="value tabular" style="color: var(--buy-fg);">${appliedCount}</strong>
      </div>
      <div class="summary-tile">
        <span class="label">Pas Geçtim</span>
        <strong class="value tabular" style="color: var(--wait-fg);">${skippedCount}</strong>
      </div>
      <div class="summary-tile">
        <span class="label">Toplam Komisyon</span>
        <strong class="value tabular">${escapeHtml(formatTRY(totalCommission, 2))}</strong>
      </div>
      <div class="summary-tile">
        <span class="label">Gerçekleşen K/Z</span>
        <strong class="value tabular" style="color: ${totalRealizedPnl >= 0 ? 'var(--buy-fg)' : 'var(--sell-fg)'};">${escapeHtml(formatTRY(totalRealizedPnl, 2))}</strong>
      </div>
    `;

    const list = el('logsList');
    if (filtered.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          <strong>Bu filtrede karar kaydı yok</strong>
          <span>Aksiyonlar sekmesinden bir işlemi "Uyguladım" veya "Pas Geçtim" olarak kaydedin.</span>
        </div>
      `;
      return;
    }

    list.innerHTML = filtered.map((log) => {
      const isApplied = log.decision === 'UYGULADIM';
      const riches = getRichesBadge(log);
      const expected = safeNumber(log.expected_price, 0);
      const executed = safeNumber(log.executed_price, 0);
      const slippageTry = Number.isFinite(Number(log.slippage_try))
        ? Number(log.slippage_try)
        : (isApplied && expected > 0 ? Number((executed - expected).toFixed(2)) : 0);
      const slippagePct = isApplied && expected > 0 ? (slippageTry / expected) * 100 : 0;
      const slipClass = slippageTry > 0 ? 'is-neg' : slippageTry < 0 ? 'is-pos' : '';
      const pnlVal = safeNumber(log.realized_pnl_try, 0);

      return `
        <article class="log-card">
          <div class="log-card-top">
            <div class="log-title-wrap">
              <strong class="ticker-code" style="font-size: 1.05rem;">${escapeHtml(log.ticker || '-')}</strong>
              <span class="instrument-badge ${isWarrantType(log.instrument_type) ? 'inst-varant' : 'inst-hisse'}">${escapeHtml(log.instrument_type || 'HISSE')}</span>
              <span class="badge ${isApplied ? 'badge-al' : 'badge-bekle'}">${escapeHtml(log.decision)}</span>
              ${log.action ? `<span class="badge ${getActionBadgeClass(log.action)}">${escapeHtml(log.action)}</span>` : ''}
            </div>
            <div class="news-badges">
              <span class="badge ${riches.cls}">${escapeHtml(riches.text)}</span>
              <span class="news-time tabular">${escapeHtml(formatDateTimeShort(log.logged_at))}</span>
            </div>
          </div>

          ${isApplied ? `
            <div class="log-metrics-grid">
              <div class="log-metric">
                <span>Gerçekleşen / Adet</span>
                <strong class="tabular">${escapeHtml(formatPrice(executed))} ₺ × ${escapeHtml(log.executed_qty || 0)}</strong>
              </div>
              <div class="log-metric">
                <span>Komisyon</span>
                <strong class="tabular">${escapeHtml(formatTRY(log.commission_try || 0, 2))}</strong>
              </div>
              <div class="log-metric">
                <span>Kayma (Orta Fiyata Göre)</span>
                <strong class="tabular ${slipClass}">${slippageTry >= 0 ? '+' : ''}${escapeHtml(formatPrice(slippageTry))} ₺ (${slippagePct >= 0 ? '+' : ''}${slippagePct.toFixed(2)}%)</strong>
              </div>
              <div class="log-metric">
                <span>Gerçekleşen K/Z</span>
                <strong class="tabular ${pnlVal > 0 ? 'is-pos' : pnlVal < 0 ? 'is-neg' : ''}">${escapeHtml(formatTRY(pnlVal, 2))}</strong>
              </div>
            </div>
          ` : ''}

          <div class="card-validity">
            <span class="tabular">${escapeHtml(log.log_id)} • Sinyal: ${escapeHtml(log.signal_id)}</span>
          </div>
          ${log.note ? `<p class="log-note">${escapeHtml(log.note)}</p>` : ''}
        </article>
      `;
    }).join('');
  }

  function renderAll() {
    const nowMs = Date.now();
    const metrics = RiskEngine.computeBudgetMetrics(appState.data);
    renderHeader();
    renderBudgetBar(metrics);
    const { evaluated } = renderActions(metrics, nowMs);
    const evaluatedNews = renderNews(nowMs);
    renderBudgetAndLocks(metrics, evaluated, evaluatedNews);
    renderLogs();
  }

  /* ========================================================================
     Canlı 1 Saniyelik Geri Sayım Güncelleyici
     ======================================================================== */
  function startLiveCountdownTicker() {
    if (appState.countdownTimerId) clearInterval(appState.countdownTimerId);
    appState.countdownTimerId = setInterval(() => {
      const nowMs = Date.now();
      const settings = RiskEngine.getEffectiveSettings(appState.data.settings);
      let needsFullRerender = false;

      // Aksiyon kartı rozetleri
      document.querySelectorAll('[data-cooldown-badge="action"]').forEach((badge) => {
        const sid = badge.getAttribute('data-signal-id');
        const raw = (appState.data.actions || []).find((a) => a.signal_id === sid);
        if (!raw) return;
        const rem = RiskEngine.computeCooldownRemainingSec(raw, settings.cooldown_minutes, nowMs);
        if (rem > 0) {
          badge.textContent = `TEYİT BEKLİYOR (${settings.cooldown_minutes} dk) • ${formatCountdown(rem)}`;
        } else {
          // Eğer hala TEYIT_BEKLIYOR değilse süre dolduğu için kart kilidini kaldır
          if (String(raw.confirm_status || '').toUpperCase() !== 'TEYIT_BEKLIYOR') {
            needsFullRerender = true;
          } else {
            badge.textContent = `TEYİT BEKLİYOR (${settings.cooldown_minutes} dk)`;
          }
        }
      });

      document.querySelectorAll('[data-countdown-target="action"]').forEach((node) => {
        const sid = node.getAttribute('data-signal-id');
        const raw = (appState.data.actions || []).find((a) => a.signal_id === sid);
        if (!raw) return;
        const rem = RiskEngine.computeCooldownRemainingSec(raw, settings.cooldown_minutes, nowMs);
        node.textContent = rem > 0 ? formatCountdown(rem) : 'TEYİT';
      });

      // Haber rozetleri
      document.querySelectorAll('[data-cooldown-badge="news"]').forEach((badge) => {
        const nid = badge.getAttribute('data-news-id');
        const raw = (appState.data.news || []).find((n) => n.news_id === nid);
        if (!raw) return;
        const rem = RiskEngine.computeCooldownRemainingSec(raw, settings.cooldown_minutes, nowMs);
        if (rem > 0) {
          badge.textContent = `TEYİT BEKLİYOR (${settings.cooldown_minutes} dk) • ${formatCountdown(rem)}`;
        } else if (String(raw.confirm_status || '').toUpperCase() !== 'TEYIT_BEKLIYOR') {
          needsFullRerender = true;
        } else {
          badge.textContent = `TEYİT BEKLİYOR (${settings.cooldown_minutes} dk)`;
        }
      });

      if (needsFullRerender) {
        renderAll();
      }
    }, 1000);
  }

  /* ========================================================================
     Sekme Geçişi
     ======================================================================== */
  function switchTab(tabName) {
    appState.activeTab = tabName;
    document.querySelectorAll('.tab-btn, .mobile-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${tabName}`);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ========================================================================
     Modal İşlemleri
     ======================================================================== */
  function getEvaluatedSignalById(signalId) {
    const raw = (appState.data.actions || []).find((a) => a.signal_id === signalId);
    if (!raw) return null;
    const metrics = RiskEngine.computeBudgetMetrics(appState.data);
    return RiskEngine.evaluateAction(raw, appState.data, metrics, Date.now());
  }

  function openModal(modalId) {
    const modal = el(modalId);
    if (modal) modal.classList.remove('hidden');
  }

  function closeModal(modalId) {
    const modal = el(modalId);
    if (modal) modal.classList.add('hidden');
    appState.modalSignalId = null;
  }

  function updateExecuteFormHints(signal) {
    const expected = getExpectedMidPrice(signal);
    const price = safeNumber(el('execPrice').value, 0);
    const qty = safeNumber(el('execQty').value, 0);
    const comm = Math.max(0, safeNumber(el('execCommission').value, 0));

    if (expected > 0 && price > 0) {
      const diff = price - expected;
      const pct = (diff / expected) * 100;
      el('execSlippageHint').textContent = `Orta: ${formatPrice(expected)} ₺ • Kayma: ${diff >= 0 ? '+' : ''}${formatPrice(diff)} ₺ (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
    } else {
      el('execSlippageHint').textContent = `Beklenen orta fiyat: ${expected > 0 ? formatPrice(expected) + ' ₺' : '-'}`;
    }

    const total = price * qty + comm;
    el('execTotalHint').textContent = total > 0 ? `Tahmini tutar: ${formatTRY(total, 2)}` : 'Tahmini tutar: -';
  }

  function openExecuteModal(signalId) {
    const signal = getEvaluatedSignalById(signalId);
    if (!signal) return;
    if (!signal.canExecute) {
      showToast(signal.lockReasons[0] || 'Bu sinyal şu anda kilitli olduğu için uygulanamaz.', 'warn');
      return;
    }

    appState.modalSignalId = signalId;
    const midPrice = getExpectedMidPrice(signal);

    el('executeModalEyebrow').textContent = `${signal.instrument_type} • ${signal.action}`;
    el('executeModalTitle').textContent = `${signal.ticker} — Uyguladım (Logla)`;

    el('executeSignalSummary').innerHTML = `
      <div><strong>${escapeHtml(signal.ticker)}</strong> (${escapeHtml(signal.instrument_type)}) • Limit: <strong class="tabular">${escapeHtml(formatPrice(signal.limit_min))} – ${escapeHtml(formatPrice(signal.limit_max))} ₺</strong> • Stop: <strong class="tabular" style="color: var(--sell-fg);">${escapeHtml(formatPrice(signal.stop_price))} ₺</strong></div>
      <div style="color: var(--text-muted); font-size: 0.78rem;">İşCep / İş Yatırım üzerinden manuel gerçekleştirdiğiniz emir bilgilerini girin.</div>
    `;

    const richesBox = el('executeRichesPreview');
    if (signal.isWarrant) {
      richesBox.className = 'riches-preview-box is-skipped';
      richesBox.innerHTML = `<strong>Riche$ Aktarım Önizleme: Gönderilmez</strong> — Varant işlemleri (<code>${escapeHtml(signal.instrument_type)}</code>) güvenlik gereği yalnızca Pusula Karar Logu'na kaydedilir.`;
    } else {
      richesBox.className = 'riches-preview-box';
      richesBox.innerHTML = `<strong>Riche$ Aktarım Önizleme:</strong> Canlı Sheets bağlıyken <code>Islemler</code> sekmesine <strong>"Kısa Vade Fırsat"</strong> stratejisiyle (<code>${signal.action === 'SAT/AZALT' ? 'SATIŞ' : 'ALIŞ'}</code>) aktarılır; G sütunu formülü korunur.`;
    }

    el('execPrice').value = midPrice > 0 ? midPrice.toFixed(2) : '';
    el('execQty').value = signal.isWarrant ? '100' : '10';
    el('execCommission').value = '4.50';
    el('execRealizedPnl').value = '0';
    el('execNote').value = 'İşCep manuel limit emir';

    updateExecuteFormHints(signal);
    openModal('executeModal');
  }

  function openSkipModal(signalId) {
    const signal = getEvaluatedSignalById(signalId);
    if (!signal) return;
    appState.modalSignalId = signalId;

    el('skipModalTitle').textContent = `${signal.ticker} — Pas Geçtim`;
    el('skipSignalSummary').innerHTML = `
      <div><strong>${escapeHtml(signal.ticker)}</strong> (${escapeHtml(signal.instrument_type)}) • Aksiyon: <strong>${escapeHtml(signal.action)}</strong></div>
      <div style="color: var(--text-muted); font-size: 0.78rem;">Pas geçilen kayıtlar Riche$ portföyüne gönderilmez.</div>
    `;

    document.querySelectorAll('#skipQuickReasons .reason-chip').forEach((chip) => {
      chip.classList.remove('selected');
    });
    el('skipNote').value = '';
    openModal('skipModal');
  }

  function openDetailModal(signalId) {
    const signal = getEvaluatedSignalById(signalId);
    if (!signal) return;
    const settings = RiskEngine.getEffectiveSettings(appState.data.settings);
    appState.modalSignalId = signalId;

    el('detailModalEyebrow').textContent = `${signal.signal_id} • ${signal.instrument_type}`;
    el('detailModalTitle').textContent = `${signal.ticker} — Detay ve Kontrol Listesi`;

    const lockAlert = signal.lockReasons.length > 0
      ? `<div class="card-lock-note ${signal.action === 'ENGELLENDI' ? 'is-blocked' : 'is-cooldown'}">
           <span>${signal.action === 'ENGELLENDI' ? '🔒' : '⏳'} ${escapeHtml(signal.lockReasons.join(' • '))}</span>
         </div>`
      : '';

    el('detailModalContent').innerHTML = `
      ${lockAlert}
      <div class="detail-kv-grid">
        <div class="level-box">
          <span class="level-label">Aksiyon / Ham Sinyal</span>
          <strong class="level-value">${escapeHtml(signal.action)} ${signal.raw_action !== signal.action ? `<span style="color:var(--text-muted);font-size:0.75rem;">(Ham: ${escapeHtml(signal.raw_action)})</span>` : ''}</strong>
        </div>
        <div class="level-box">
          <span class="level-label">Haber Etkisi</span>
          <strong class="level-value">${escapeHtml(getImpactLabel(signal.news_impact))}</strong>
        </div>
        <div class="level-box">
          <span class="level-label">Limit Fiyat Aralığı</span>
          <strong class="level-value tabular">${escapeHtml(formatPrice(signal.limit_min))} – ${escapeHtml(formatPrice(signal.limit_max))} ₺</strong>
        </div>
        <div class="level-box">
          <span class="level-label">Stop Seviyesi</span>
          <strong class="level-value is-stop tabular">${escapeHtml(formatPrice(signal.stop_price))} ₺</strong>
        </div>
        <div class="level-box">
          <span class="level-label">Geçerlilik Penceresi</span>
          <strong class="level-value">${escapeHtml(signal.valid_until || '-')}</strong>
        </div>
        <div class="level-box">
          <span class="level-label">Riche$ Aktarımı</span>
          <strong class="level-value">${signal.isWarrant ? 'Gönderilmez (Varant)' : 'Kısa Vade Fırsat'}</strong>
        </div>
      </div>

      <div class="modal-info-strip">
        <strong>Haber / Gerekçe Özeti</strong>
        <span>${escapeHtml(signal.news_summary)}</span>
      </div>

      ${signal.isWarrant ? `
        <div class="warrant-meta-box ${signal.days_to_expiry !== null && signal.days_to_expiry < settings.min_warrant_days ? 'is-danger' : ''}">
          <div class="warrant-meta-top">
            <span class="tabular">Kalan Vade: ${signal.days_to_expiry !== null ? escapeHtml(signal.days_to_expiry) + ' gün' : 'Bilinmiyor'}</span>
            <span>Asgari Kilit: ${escapeHtml(settings.min_warrant_days)} gün</span>
          </div>
          <span class="theta-warning">Varantta zaman erimesi (Theta) ve kaldıraç riski yüksektir. Günlük zarar limiti: ${escapeHtml(formatTRY(settings.max_daily_warrant_loss_try))}.</span>
        </div>
      ` : ''}

      <div>
        <h4 style="margin: 0 0 8px; font-size: 0.9rem;">İşCep / İş Yatırım Manuel Emir Kontrol Listesi</h4>
        <ul class="detail-checklist">
          <li><input type="checkbox" /> <span>Piyasa emri değil, belirlenen <strong>limit fiyat aralığında</strong> emir giriyorum.</span></li>
          <li><input type="checkbox" /> <span>Stop seviyesini (<strong>${escapeHtml(formatPrice(signal.stop_price))} ₺</strong>) zihinsel veya manuel alarm olarak tanımladım.</span></li>
          <li><input type="checkbox" /> <span>${signal.isWarrant ? 'Varant bütçemi ve kalan vadeyi kontrol ettim; yüksek riskin farkındayım.' : 'Hisse bütçemdeki kalan tutarı kontrol ettim.'}</span></li>
          <li><input type="checkbox" /> <span>Haber sakinleşme süresinin (${escapeHtml(settings.cooldown_minutes)} dk) tamamlandığını teyit ettim.</span></li>
          <li><input type="checkbox" /> <span>Bu uygulamanın kesin getiri vaadi veya yatırım tavsiyesi içermediğini biliyorum.</span></li>
        </ul>
      </div>
    `;

    const proceedBtn = el('detailProceedBtn');
    proceedBtn.disabled = !signal.canExecute;
    proceedBtn.textContent = signal.action === 'ENGELLENDI'
      ? 'Kilitli (Engellendi)'
      : signal.inCooldown
        ? 'Sakinleşme Bekleniyor'
        : 'Uyguladım (Logla)';

    openModal('detailModal');
  }

  /* ========================================================================
     Veri Kaydetme & Senkronizasyon Akışları
     ======================================================================== */
  async function persistDecision(logEntry, postBody) {
    // Önce yerel state'e yaz (anında UI tepkisi)
    appState.data.logs = [logEntry, ...(appState.data.logs || [])];
    appState.data.last_sync_at = formatDateTimeShort(new Date());
    DataService.saveLocalState(appState.data);
    renderAll();

    const apiUrl = DataService.getApiUrl();
    if (!apiUrl) {
      showToast(`${logEntry.ticker} kararı yerel (Mock) olarak kaydedildi.`, 'success');
      return;
    }

    try {
      const resp = await DataService.postToRemote(apiUrl, postBody);
      if (resp && resp.ok === false) {
        throw new Error(resp.error || 'Kayıt sunucu tarafından reddedildi');
      }
      // Sunucu riche$ senkron bilgisini döndürdüyse güncelle
      if (resp?.riches_synced) {
        const idx = appState.data.logs.findIndex((l) => l.log_id === logEntry.log_id);
        if (idx >= 0) {
          appState.data.logs[idx].riches_synced = resp.riches_synced;
          DataService.saveLocalState(appState.data);
          renderAll();
        }
      }
      showToast(`${logEntry.ticker} kararı Google Sheets'e senkronize edildi.`, 'success');
    } catch (err) {
      DataService.enqueueRequest(postBody);
      renderHeader();
      showToast(`Bağlantı hatası: kayıt yerel kuyruğa eklendi (${err.message}).`, 'warn');
    }
  }

  async function refreshData() {
    if (appState.isRefreshing) return;
    appState.isRefreshing = true;
    const btn = el('refreshBtn');
    btn.classList.add('is-spinning');

    try {
      const apiUrl = DataService.getApiUrl();
      if (!apiUrl) {
        appState.data.last_sync_at = formatDateTimeShort(new Date());
        DataService.saveLocalState(appState.data);
        renderAll();
        showToast('Mock veriler güncellendi (yerel mod).', 'info');
        return;
      }

      // Önce kuyrukta bekleyen varsa göndermeyi dene
      const queueResult = await DataService.syncPendingQueue();
      const remote = await DataService.fetchAllFromRemote(apiUrl);
      appState.data = {
        ...appState.data,
        ...remote,
        manual_warrant_loss_override: appState.data.manual_warrant_loss_override
      };
      DataService.saveLocalState(appState.data);
      renderAll();

      if (queueResult.synced > 0) {
        showToast(`Canlı Sheets yenilendi ve ${queueResult.synced} bekleyen kayıt gönderildi.`, 'success');
      } else {
        showToast('Canlı Sheets verileri yenilendi.', 'success');
      }
    } catch (err) {
      renderAll();
      showToast(`Canlı yenileme başarısız, yerel önbellek gösteriliyor: ${err.message}`, 'warn');
    } finally {
      appState.isRefreshing = false;
      btn.classList.remove('is-spinning');
    }
  }

  function exportLogsCsv() {
    const logs = appState.data.logs || [];
    if (logs.length === 0) {
      showToast('Dışa aktarılacak karar logu bulunamadı.', 'warn');
      return;
    }

    const headers = [
      'log_id',
      'logged_at',
      'signal_id',
      'ticker',
      'instrument_type',
      'action',
      'decision',
      'expected_price',
      'executed_price',
      'executed_qty',
      'commission_try',
      'slippage_try',
      'realized_pnl_try',
      'riches_synced',
      'note'
    ];

    const rows = logs.map((l) =>
      headers.map((h) => csvCell(l[h] ?? '')).join(';')
    );

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pusula_karar_logu_${getTodayKey()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Karar Logu CSV olarak indirildi.', 'success');
  }

  /* ========================================================================
     Olay Bağlayıcıları
     ======================================================================== */
  function bindEvents() {
    // Sekmeler (masaüstü + mobil)
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });

    el('sourceBadgeBtn').addEventListener('click', () => switchTab('budget'));
    el('gotoBudgetFromLockBtn').addEventListener('click', () => switchTab('budget'));
    el('refreshBtn').addEventListener('click', refreshData);

    el('pendingQueueBtn').addEventListener('click', async () => {
      const res = await DataService.syncPendingQueue();
      renderHeader();
      if (res.synced > 0) {
        showToast(`${res.synced} bekleyen kayıt sunucuya gönderildi.`, 'success');
      } else {
        showToast('Bekleyen kayıtlar henüz gönderilemedi. Bağlantıyı kontrol edin.', 'warn');
      }
    });

    // Aksiyon filtreleri
    document.querySelectorAll('[data-action-filter]').forEach((pill) => {
      pill.addEventListener('click', () => {
        appState.actionFilter = pill.getAttribute('data-action-filter');
        document.querySelectorAll('[data-action-filter]').forEach((p) => {
          p.classList.toggle('active', p === pill);
        });
        renderActions(RiskEngine.computeBudgetMetrics(appState.data), Date.now());
      });
    });

    // Log filtreleri
    document.querySelectorAll('[data-log-filter]').forEach((pill) => {
      pill.addEventListener('click', () => {
        appState.logFilter = pill.getAttribute('data-log-filter');
        document.querySelectorAll('[data-log-filter]').forEach((p) => {
          p.classList.toggle('active', p === pill);
        });
        renderLogs();
      });
    });

    el('exportCsvBtn').addEventListener('click', exportLogsCsv);

    // Aksiyon kart buton delegasyonu
    el('actionsGrid').addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-cmd]');
      if (!btn) return;
      const cmd = btn.getAttribute('data-cmd');
      const signalId = btn.getAttribute('data-signal-id');
      if (cmd === 'execute') openExecuteModal(signalId);
      else if (cmd === 'skip') openSkipModal(signalId);
      else if (cmd === 'detail') openDetailModal(signalId);
    });

    // Detail modal'dan Uyguladım'a geçiş
    el('detailProceedBtn').addEventListener('click', () => {
      const sid = appState.modalSignalId;
      closeModal('detailModal');
      if (sid) openExecuteModal(sid);
    });

    // Modal kapatma
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) {
          closeModal(backdrop.id);
        }
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        ['executeModal', 'skipModal', 'detailModal'].forEach(closeModal);
      }
    });

    // Uyguladım formu canlı kayma & tutar hesaplama
    ['execPrice', 'execQty', 'execCommission'].forEach((id) => {
      el(id).addEventListener('input', () => {
        const signal = getEvaluatedSignalById(appState.modalSignalId);
        if (signal) updateExecuteFormHints(signal);
      });
    });

    // Uyguladım formu gönderimi
    el('executeForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const signal = getEvaluatedSignalById(appState.modalSignalId);
      if (!signal) return;
      if (!signal.canExecute) {
        showToast('Bu sinyal risk kilitleri nedeniyle uygulanamaz.', 'warn');
        return;
      }

      const executedPrice = safeNumber(el('execPrice').value, 0);
      const executedQty = Math.floor(safeNumber(el('execQty').value, 0));
      const commissionTry = Math.max(0, safeNumber(el('execCommission').value, 0));
      const realizedPnlTry = safeNumber(el('execRealizedPnl').value, 0);
      const note = String(el('execNote').value || '').trim();

      if (executedPrice <= 0 || executedQty <= 0) {
        showToast('Lütfen geçerli fiyat ve adet girin.', 'error');
        return;
      }

      const expectedPrice = getExpectedMidPrice(signal);
      const slippageTry = expectedPrice > 0 ? Number((executedPrice - expectedPrice).toFixed(2)) : 0;
      const logId = generateLogId();
      const isLive = DataService.isLiveMode();

      const richesStatus = signal.isWarrant
        ? 'ATLANDI_VARANT'
        : isLive
          ? 'SYNCED'
          : 'BEKLEMEDE_MOCK';

      const logEntry = {
        log_id: logId,
        signal_id: signal.signal_id,
        decision: 'UYGULADIM',
        executed_price: executedPrice,
        executed_qty: executedQty,
        commission_try: commissionTry,
        note: note || 'İşCep manuel limit emir',
        logged_at: formatDateTimeShort(new Date()),
        ticker: signal.ticker,
        instrument_type: signal.instrument_type,
        action: signal.action,
        expected_price: expectedPrice,
        slippage_try: slippageTry,
        realized_pnl_try: realizedPnlTry,
        riches_synced: richesStatus
      };

      const postBody = {
        type: 'log_decision',
        payload: {
          log_id: logId,
          signal_id: signal.signal_id,
          decision: 'UYGULADIM',
          ticker: signal.ticker,
          instrument_type: signal.instrument_type,
          action: signal.action,
          executed_price: executedPrice,
          expected_price: expectedPrice,
          executed_qty: executedQty,
          commission_try: commissionTry,
          realized_pnl_try: realizedPnlTry,
          note: logEntry.note
        }
      };

      closeModal('executeModal');
      await persistDecision(logEntry, postBody);
    });

    // Pas Geçtim hızlı nedenler
    el('skipQuickReasons').addEventListener('click', (event) => {
      const chip = event.target.closest('.reason-chip');
      if (!chip) return;
      document.querySelectorAll('#skipQuickReasons .reason-chip').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
      el('skipNote').value = chip.getAttribute('data-reason') || '';
    });

    // Pas Geçtim formu gönderimi
    el('skipForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const signal = getEvaluatedSignalById(appState.modalSignalId);
      if (!signal) return;
      const note = String(el('skipNote').value || '').trim();
      if (!note) {
        showToast('Lütfen kısa bir pas geçme nedeni seçin veya yazın.', 'warn');
        return;
      }

      const logId = generateLogId();
      const logEntry = {
        log_id: logId,
        signal_id: signal.signal_id,
        decision: 'PAS_GECTIM',
        executed_price: 0,
        executed_qty: 0,
        commission_try: 0,
        note,
        logged_at: formatDateTimeShort(new Date()),
        ticker: signal.ticker,
        instrument_type: signal.instrument_type,
        action: signal.action,
        expected_price: getExpectedMidPrice(signal),
        slippage_try: 0,
        realized_pnl_try: 0,
        riches_synced: 'ATLANDI_PAS_GECTIM'
      };

      const postBody = {
        type: 'log_decision',
        payload: {
          log_id: logId,
          signal_id: signal.signal_id,
          decision: 'PAS_GECTIM',
          ticker: signal.ticker,
          instrument_type: signal.instrument_type,
          action: signal.action,
          executed_price: 0,
          expected_price: logEntry.expected_price,
          executed_qty: 0,
          commission_try: 0,
          realized_pnl_try: 0,
          note
        }
      };

      closeModal('skipModal');
      await persistDecision(logEntry, postBody);
    });

    // Risk & Bütçe ayarları kaydetme
    el('settingsForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const rawMinDays = Math.floor(safeNumber(el('inputMinWarrantDays').value, MIN_ALLOWED_WARRANT_DAYS));
      const feedback = el('settingsFeedback');

      const nextSettings = {
        stock_budget_try: Math.max(0, safeNumber(el('inputStockBudget').value, DEFAULT_SETTINGS.stock_budget_try)),
        warrant_budget_try: Math.max(0, safeNumber(el('inputWarrantBudget').value, DEFAULT_SETTINGS.warrant_budget_try)),
        max_daily_warrant_loss_try: Math.max(0, safeNumber(el('inputMaxWarrantLoss').value, DEFAULT_SETTINGS.max_daily_warrant_loss_try)),
        min_warrant_days: Math.max(MIN_ALLOWED_WARRANT_DAYS, rawMinDays),
        cooldown_minutes: Math.max(1, Math.floor(safeNumber(el('inputCooldownMinutes').value, DEFAULT_SETTINGS.cooldown_minutes)))
      };

      if (rawMinDays < MIN_ALLOWED_WARRANT_DAYS) {
        feedback.className = 'form-feedback is-warn';
        feedback.textContent = `Güvenlik kuralı: Asgari varant vade kilidi en az ${MIN_ALLOWED_WARRANT_DAYS} gün olarak sabitlendi.`;
        showToast(`Varant vade kilidi ${MIN_ALLOWED_WARRANT_DAYS} gün altına indirilemez.`, 'warn');
      } else {
        feedback.className = 'form-feedback';
        feedback.textContent = 'Ayarlar kaydedildi.';
      }

      appState.data.settings = nextSettings;
      DataService.saveLocalState(appState.data);
      renderAll();

      const apiUrl = DataService.getApiUrl();
      if (apiUrl) {
        const body = { type: 'update_settings', payload: nextSettings };
        try {
          const resp = await DataService.postToRemote(apiUrl, body);
          if (resp && resp.ok === false) throw new Error(resp.error || 'Reddedildi');
          feedback.textContent = 'Ayarlar Google Sheets ile senkronize edildi.';
          showToast('Ayarlar canlı Sheets\'e kaydedildi.', 'success');
        } catch (err) {
          DataService.enqueueRequest(body);
          renderHeader();
          feedback.className = 'form-feedback is-warn';
          feedback.textContent = `Yerelde kaydedildi, senkron kuyruğa alındı (${err.message}).`;
        }
      } else {
        showToast('Risk ve bütçe ayarları güncellendi (Mock Mod).', 'success');
      }
    });

    // Manuel günlük varant zararı güncelleme / test
    el('applyManualLossBtn').addEventListener('click', () => {
      const val = Math.max(0, safeNumber(el('inputManualWarrantLoss').value, 0));
      appState.data.manual_warrant_loss_override = val;
      DataService.saveLocalState(appState.data);
      renderAll();
      const metrics = RiskEngine.computeBudgetMetrics(appState.data);
      showToast(
        metrics.warrantLossLimitReached
          ? `Günlük zarar ${formatTRY(val)} — Varant AL kilidi DEVREDE!`
          : `Günlük varant zararı ${formatTRY(val)} olarak güncellendi.`,
        metrics.warrantLossLimitReached ? 'warn' : 'info'
      );
    });

    el('simulateLossBreachBtn').addEventListener('click', () => {
      const limit = RiskEngine.getEffectiveSettings(appState.data.settings).max_daily_warrant_loss_try;
      const simulated = limit > 0 ? limit + 150 : 1000;
      appState.data.manual_warrant_loss_override = simulated;
      DataService.saveLocalState(appState.data);
      renderAll();
      showToast(`Test kilidi açıldı (${formatTRY(simulated)}). Aksiyonlar ekranında varant AL sinyalleri gizlendi.`, 'warn');
    });

    el('resetDailyLossBtn').addEventListener('click', () => {
      appState.data.manual_warrant_loss_override = null;
      DataService.saveLocalState(appState.data);
      renderAll();
      showToast('Manuel zarar override sıfırlandı.', 'success');
    });

    // API URL kaydet / test / mock sıfırla
    el('saveApiUrlBtn').addEventListener('click', async () => {
      const rawUrl = normalizeApiUrl(el('inputApiUrl').value);
      const feedback = el('apiFeedback');
      if (rawUrl && !/^https?:\/\//i.test(rawUrl)) {
        feedback.className = 'form-feedback is-error';
        feedback.textContent = 'Lütfen https:// ile başlayan geçerli bir Apps Script URL girin.';
        return;
      }

      DataService.setApiUrl(rawUrl);
      if (!rawUrl) {
        appState.data.source = 'mock';
        DataService.saveLocalState(appState.data);
        renderAll();
        feedback.className = 'form-feedback';
        feedback.textContent = 'API_URL temizlendi. Uygulama Mock + localStorage modunda çalışıyor.';
        showToast('Mock moda geçildi.', 'info');
        return;
      }

      feedback.className = 'form-feedback';
      feedback.textContent = 'API_URL kaydedildi, canlı veriler çekiliyor...';
      await refreshData();
      feedback.textContent = appState.data.source === 'sheets'
        ? 'API_URL kaydedildi ve Canlı Sheets senkronize edildi.'
        : 'API_URL kaydedildi; bağlantı kurulamazsa yerel önbellek kullanılır.';
    });

    el('testApiUrlBtn').addEventListener('click', async () => {
      const url = normalizeApiUrl(el('inputApiUrl').value) || DataService.getApiUrl();
      const feedback = el('apiFeedback');
      if (!url) {
        feedback.className = 'form-feedback is-warn';
        feedback.textContent = 'Test etmek için önce bir API_URL girin.';
        return;
      }

      feedback.className = 'form-feedback';
      feedback.textContent = 'Bağlantı test ediliyor...';
      try {
        await DataService.pingRemote(url);
        feedback.className = 'form-feedback';
        feedback.textContent = 'Bağlantı başarılı ✓ Apps Script yanıt verdi.';
        showToast('API bağlantısı doğrulandı.', 'success');
      } catch (err) {
        feedback.className = 'form-feedback is-error';
        feedback.textContent = `Bağlantı hatası: ${err.message}`;
        showToast('API bağlantı testi başarısız.', 'error');
      }
    });

    el('resetMockDataBtn').addEventListener('click', () => {
      const freshMock = createMockState();
      appState.data = freshMock;
      DataService.saveLocalState(freshMock);
      DataService.savePendingQueue([]);
      renderAll();
      el('apiFeedback').className = 'form-feedback';
      el('apiFeedback').textContent = 'Yerel mock veriler ve geri sayımlar varsayılana sıfırlandı.';
      showToast('Mock veriler sıfırlandı.', 'info');
    });
  }

  /* ========================================================================
     Service Worker Kaydı
     ======================================================================== */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service worker kaydedilemedi:', err);
      });
    });
  }

  /* ========================================================================
     Başlatma
     ======================================================================== */
  function init() {
    bindEvents();
    renderAll();
    startLiveCountdownTicker();
    registerServiceWorker();

    if (DataService.isLiveMode()) {
      refreshData();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
