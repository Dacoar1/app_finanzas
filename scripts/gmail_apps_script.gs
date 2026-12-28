/**
 * =============================================================================
 * app_finanzas — Google Apps Script para Buzón Gmail Dedicado (Opción A)
 * =============================================================================
 *
 * CONFIGURACIÓN EN 3 PASOS:
 *
 * 1) Reenvío desde tus dos cuentas personales al buzón Gmail dedicado:
 *    - En la cuenta de MyInvestor -> Gmail Ajustes -> Reenvío y correo POP/IMAP ->
 *      Añadir dirección de reenvío (tu buzón dedicado) y crear un filtro:
 *        De: notificaciones@myinvestor.es
 *        Asunto: "CONFIRMACIÓN DE OPERACIÓN DE VALORES"
 *        Acción: Reenviar a <buzón-dedicado>
 *    - En la cuenta de Crypto.com -> Añadir misma dirección de reenvío y crear filtro:
 *        Asunto: "CRO sell request confirmed"
 *        Acción: Reenviar a <buzón-dedicado>
 *
 * 2) En el buzón Gmail dedicado -> https://script.google.com -> Nuevo proyecto:
 *    - Pega este archivo completo.
 *    - Ve a "Configuración del proyecto" (icono rueda) -> "Propiedades de secuencia de comandos":
 *        WEBHOOK_URL  = https://finanzas-dca.duckdns.org/api/ingest/email
 *        INGEST_TOKEN = <el mismo valor que INGEST_API_TOKEN en el .env de tu VM>
 *
 * 3) Activadores (Triggers):
 *    - Crea un activador por tiempo para `syncRecentEmails` cada 15 minutos.
 *    - Para importar correos históricos (backfill), reenvía tus correos antiguos al buzón
 *      dedicado y ejecuta manualmente `backfillHistoricalEmails` una sola vez.
 */

const PROCESSED_LABEL_NAME = "app_finanzas/procesado";
const BATCH_SIZE = 30;

function getConfig_() {
  const props = PropertiesService.getScriptProperties();
  const webhookUrl = props.getProperty("WEBHOOK_URL");
  const ingestToken = props.getProperty("INGEST_TOKEN");
  if (!webhookUrl || !ingestToken) {
    throw new Error("Configura WEBHOOK_URL e INGEST_TOKEN en Propiedades del Script.");
  }
  return { webhookUrl, ingestToken };
}

function getOrCreateLabel_(name) {
  let label = GmailApp.getUserLabelByName(name);
  if (!label) {
    label = GmailApp.createLabel(name);
  }
  return label;
}

function looksLikeBrokerEmail_(subject, bodyText) {
  const s = (subject || "").toLowerCase();
  const b = (bodyText || "").toLowerCase();
  return (
    s.includes("confirmación de operación de valores") ||
    s.includes("confirmacion de operacion de valores") ||
    s.includes("orden de traspaso de iic") ||
    s.includes("cro sell request confirmed") ||
    (b.includes("código isin:") && b.includes("referencia operación")) ||
    (b.includes("código isin:") && b.includes("referencia traspaso")) ||
    (b.includes("you have sold") && b.includes("btc"))
  );
}

function sendMessageToWebhook_(message, cfg) {
  const subject = message.getSubject() || "";
  const bodyText = message.getPlainBody() || "";
  const bodyHtml = message.getBody() || "";

  if (!looksLikeBrokerEmail_(subject, bodyText)) {
    Logger.log("Ignorado correo no relacionado: " + subject);
    return true; // Etiquetar igualmente para no re-escanear ruido
  }

  const headerMsgId = message.getHeader("Message-ID") || message.getId();
  const payload = {
    message_id: headerMsgId.replace(/[<>]/g, "").trim(),
    sender: message.getFrom() || "",
    subject: subject,
    received_at: message.getDate().toISOString(),
    body_text: bodyText,
    body_html: bodyHtml,
  };

  const response = UrlFetchApp.fetch(cfg.webhookUrl, {
    method: "post",
    contentType: "application/json",
    headers: {
      "X-Ingest-Token": cfg.ingestToken,
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });

  const code = response.getResponseCode();
  const respBody = response.getContentText();
  Logger.log("HTTP " + code + " | " + subject + " | " + respBody);

  return code >= 200 && code < 300;
}

/**
 * Trigger periódico recomendado: cada 15 minutos.
 */
function syncRecentEmails() {
  const cfg = getConfig_();
  const label = getOrCreateLabel_(PROCESSED_LABEL_NAME);
  const query = '-label:"' + PROCESSED_LABEL_NAME + '" newer_than:7d';
  const threads = GmailApp.search(query, 0, BATCH_SIZE);

  for (const thread of threads) {
    let allOk = true;
    for (const msg of thread.getMessages()) {
      const ok = sendMessageToWebhook_(msg, cfg);
      if (!ok) allOk = false;
    }
    if (allOk) {
      thread.addLabel(label);
    }
  }
}

/**
 * Ejecución manual para importar todos los correos históricos del buzón dedicado.
 * Procesa lotes de 30 hilos para respetar el límite de 6 min de Google Apps Script.
 */
function backfillHistoricalEmails() {
  const cfg = getConfig_();
  const label = getOrCreateLabel_(PROCESSED_LABEL_NAME);
  const query = '-label:"' + PROCESSED_LABEL_NAME + '"';

  let processedThreads = 0;
  while (processedThreads < 150) {
    const threads = GmailApp.search(query, 0, BATCH_SIZE);
    if (threads.length === 0) {
      Logger.log("Backfill completado. Total hilos procesados: " + processedThreads);
      return;
    }
    for (const thread of threads) {
      let allOk = true;
      for (const msg of thread.getMessages()) {
        const ok = sendMessageToWebhook_(msg, cfg);
        if (!ok) allOk = false;
        Utilities.sleep(250);
      }
      if (allOk) {
        thread.addLabel(label);
      }
      processedThreads++;
    }
  }
  Logger.log("Lote de backfill pausado tras 150 hilos; vuelve a ejecutar para continuar.");
}
