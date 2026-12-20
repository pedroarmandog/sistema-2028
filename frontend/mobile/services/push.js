/* ============================================================
   PetHub Mobile — Push Notification Service
   Gerencia Web Push API: permissão, subscription e preferências.
   Usa VAPID keys do backend para segurança.
   ============================================================ */

window.MobilePush = (function () {
  "use strict";

  let _swRegistration = null;

  /**
   * Configura o service worker registration (chamado pelo app.js).
   */
  function setRegistration(reg) {
    _swRegistration = reg;
  }

  /**
   * Verifica se o browser suporta Push Notifications.
   */
  function isSupported() {
    return (
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window
    );
  }

  /**
   * Retorna o status atual de permissão.
   * @returns {"default"|"granted"|"denied"|"unsupported"}
   */
  function getPermissionStatus() {
    if (!isSupported()) return "unsupported";
    return Notification.permission;
  }

  /**
   * Solicita permissão e registra a subscription no backend.
   * @returns {Promise<{ok: boolean, message: string}>}
   */
  let _ativacao = null;
  function ativarNotificacoes() {
    if (_ativacao) return _ativacao;
    _ativacao = ativar().finally(() => {
      _ativacao = null;
    });
    return _ativacao;
  }
  function scopeCorreto(reg) {
    try { return new URL(reg.scope).href === new URL("/mobile/", window.location.origin).href; } catch { return false; }
  }
  async function registroDoGestor() {
    if (!scopeCorreto(_swRegistration)) {
      const reg = await navigator.serviceWorker.getRegistration?.("/mobile/");
      _swRegistration = scopeCorreto(reg) ? reg : await navigator.serviceWorker.register("/mobile/service-worker.js", { scope: "/mobile/" });
    }
    if (!scopeCorreto(_swRegistration)) throw Object.assign(Error("Não foi possível identificar as notificações do app do gestor."), { code: "PUSH_SCOPE_INVALID" });
    return ativa(_swRegistration);
  }
  async function ativa(reg) {
    if (reg?.active && reg.active.state !== "redundant") return reg;
    const worker = reg?.installing || reg?.waiting;
    if (!worker)
      throw Object.assign(
        Error("Service Worker ainda não está ativo. Reabra o aplicativo."),
        { code: "PUSH_SW_INACTIVE" },
      );
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        worker.removeEventListener("statechange", check);
        reject(
          Object.assign(
            Error(
              "O aplicativo ainda está atualizando. Reabra e tente novamente.",
            ),
            { code: "PUSH_SW_TIMEOUT" },
          ),
        );
      }, 10000);
      function check() {
        if (reg.active) {
          clearTimeout(timer);
          worker.removeEventListener("statechange", check);
          resolve();
        }
      }
      worker.addEventListener("statechange", check);
      check();
    });
    return reg;
  }
  const mesmosBytes = (a, b) => {
    if (!a) return false;
    const x = ArrayBuffer.isView(a)
      ? new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
      : new Uint8Array(a);
    return x.length === b.length && x.every((n, i) => n === b[i]);
  };
  async function ativar() {
    if (!isSupported())
      return {
        ok: false,
        code: "PUSH_UNSUPPORTED",
        message:
          "Notificações não suportadas neste navegador. No iPhone, abra o app instalado na Tela de Início.",
      };
    if (window.isSecureContext === false)
      return {
        ok: false,
        code: "PUSH_HTTPS_REQUIRED",
        message: "Abra o aplicativo usando HTTPS para ativar notificações.",
      };
    if (navigator.onLine === false)
      return {
        ok: false,
        code: "PUSH_OFFLINE",
        message: "Conecte-se à internet e tente novamente.",
      };
    let etapa = "permissao";
    try {
      if (
        Notification.permission !== "granted" &&
        (await Notification.requestPermission()) !== "granted"
      )
        return {
          ok: false,
          code: "PUSH_PERMISSION_DENIED",
          message:
            "Permita notificações nas configurações deste navegador para o PetHub.",
        };
      etapa = "service-worker";
      const reg = await registroDoGestor();
      etapa = "vapid";
      const { vapidPublicKey } = await MobileApi.get(
        "/api/push/vapid-public-key",
      );
      const key = urlBase64ToUint8Array(String(vapidPublicKey || "").trim());
      if (key.length !== 65 || key[0] !== 4)
        throw Object.assign(
          Error(
            "A chave pública de notificações do servidor é inválida. Verifique o par VAPID no Render.",
          ),
          { code: "PUSH_VAPID_INVALID" },
        );
      etapa = "inscricao";
      let sub = await reg.pushManager.getSubscription();
      // Reutilizar inscrições válidas; renovar somente a inscrição deste dispositivo ligada a outra chave.
      if (
        sub?.options?.applicationServerKey &&
        !mesmosBytes(sub.options.applicationServerKey, key)
      ) {
        if (!(await sub.unsubscribe()))
          throw Error(
            "Não foi possível atualizar a inscrição antiga deste dispositivo.",
          );
        sub = null;
      }
      if (!sub) {
        try {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          });
        } catch (e) {
          if (e.name !== "AbortError") throw e;
          await new Promise((r) => setTimeout(r, 600));
          sub = await reg.pushManager.getSubscription();
          if (!sub)
            sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: key,
            });
        }
      }
      etapa = "salvar";
      const salvar = atual => MobileApi.post("/api/push/subscribe", { ...atual.toJSON(), plataforma: detectarPlataforma() });
      try { await salvar(sub); }
      catch (err) {
        if (err.status !== 409 || err.body?.code !== "PUSH_SUBSCRIPTION_CONFLICT") throw err;
        // O registro antigo no servidor não é transferido a outro usuário/empresa.
        // Renova somente a inscrição do Service Worker próprio deste app.
        if (!(await sub.unsubscribe())) throw Error("Não foi possível renovar a inscrição deste aparelho.");
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        await salvar(sub); // uma tentativa, sem loop em caso de conflito persistente
      }
      return { ok: true, message: "Notificações ativadas com sucesso" };
    } catch (e) {
      console.warn("[Push] Ativação não concluída:", etapa, e.code || e.name);
      const servico =
        etapa === "inscricao" &&
        (e.name === "AbortError" ||
          /push service|registration failed/i.test(e.message));
      return {
        ok: false,
        code: servico
          ? "PUSH_SERVICE_UNAVAILABLE"
          : e.code || "PUSH_ACTIVATION_FAILED",
        etapa,
        message: servico
          ? "O serviço de notificações do navegador não conseguiu registrar este dispositivo. Tente novamente em outra rede, verifique se notificações estão liberadas e se VPN ou bloqueadores estão impedindo o serviço push. As demais funções do app continuam disponíveis."
          : e.message || "Não foi possível ativar notificações.",
      };
    }
  }

  /**
   * Remove a subscription e desregistra no backend.
   */
  async function desativarNotificacoes() {
    if (!scopeCorreto(_swRegistration))
      return { ok: false, message: "Abra o app do gestor para alterar suas notificações." };

    try {
      const subscription = await _swRegistration.pushManager.getSubscription();
      if (subscription) {
        await MobileApi.request("/api/push/unsubscribe", { method: "DELETE", body: { endpoint: subscription.endpoint } });
        if (!(await subscription.unsubscribe())) throw Error("A inscrição foi desativada no servidor, mas o navegador ainda precisa ser atualizado.");
      }
      return { ok: true, message: "Notificações desativadas" };
    } catch (err) {
      console.error("[Push] Erro ao desativar:", err);
      return { ok: false, message: err.message };
    }
  }

  /**
   * Verifica se há uma subscription ativa.
   */
  async function isSubscribed() {
    if (!scopeCorreto(_swRegistration)) return false;
    try {
      const sub = await _swRegistration.pushManager.getSubscription();
      if (!sub || Notification.permission !== "granted") return false;
      const status = await MobileApi.post("/api/push/status", {
        endpoint: sub.endpoint,
      });
      return status.ativo === true;
    } catch (_) {
      return false;
    }
  }

  /**
   * Busca preferências de notificação do usuário.
   */
  async function getPreferencias() {
    try {
      return await MobileApi.get("/api/push/preferences");
    } catch (_) {
      return _defaultPreferencias();
    }
  }

  /**
   * Salva preferências de notificação.
   */
  async function salvarPreferencias(prefs) {
    return MobileApi.put("/api/push/preferences", { preferencias: prefs });
  }

  /** Preferências padrão */
  function _defaultPreferencias() {
    return {
      novo_agendamento: true,
      checkin_pet: true,
      servico_concluido: true,
      pagamento_recebido: true,
      cancelamento: true,
      estoque_baixo: false,
      meta_atingida: true,
      novo_cliente: false,
    };
  }

  /** Detecta plataforma do dispositivo */
  function detectarPlataforma() {
    const ua = navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod/.test(ua)) return "ios";
    if (/android/.test(ua)) return "android";
    return "desktop";
  }

  /** Converte Base64 URL-safe para Uint8Array (necessário para VAPID) */
  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding)
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  navigator.serviceWorker?.addEventListener?.("message", event => {
    if (event.data?.type !== "PUSH_RENEW_REQUIRED") return;
    try {
      const from = new URL(event.source?.scriptURL);
      if (from.origin !== window.location.origin || from.pathname !== "/mobile/service-worker.js") return;
    } catch { return; }
    window.MobileToast?.info?.("O navegador alterou a inscrição de notificações. Abra Mais e ative as notificações para renová-la com seu acesso atual.");
  });

  return {
    setRegistration,
    isSupported,
    getPermissionStatus,
    ativarNotificacoes,
    desativarNotificacoes,
    isSubscribed,
    getPreferencias,
    salvarPreferencias,
  };
})();
