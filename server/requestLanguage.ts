import fs from 'node:fs';
import type { NextFunction, Request, Response } from 'express';
import {
  getUiLanguageMeta,
  normalizeUiLanguage,
  type UiLanguage,
} from '../src/i18n/supportedLanguages.ts';
import {
  tFromDict,
  type TranslationDict,
  type TranslationParams,
} from '../src/i18n/i18nEngine.ts';

export const UI_LANGUAGE_HEADER = 'x-ui-language';

export interface RequestWithUiLanguage extends Request {
  uiLanguage?: UiLanguage;
}

type LanguageRequestLike = {
  uiLanguage?: UiLanguage;
  headers?: Record<string, unknown>;
  header?: (name: string) => string | undefined;
  body?: Record<string, unknown> | unknown;
  query?: Record<string, unknown>;
};

function readHeaderValue(req: LanguageRequestLike, name: string): string {
  if (typeof req.header === 'function') {
    const val = req.header(name);
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === 'string' && raw[0].trim()) return raw[0].trim();
  return '';
}

/**
 * Resolves the active `UiLanguage` for any incoming Express request.
 * Priority: explicit body `preferredLanguage`/`uiLanguage` -> `X-UI-Language` header -> query `uiLanguage` -> `req.uiLanguage` -> `'en'`.
 */
export function resolveRequestUiLanguage(req?: LanguageRequestLike | null): UiLanguage {
  if (!req) return 'en';
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : null;

  const bodyPref =
    (typeof body?.preferredLanguage === 'string' && body.preferredLanguage.trim()) ||
    (typeof body?.uiLanguage === 'string' && body.uiLanguage.trim()) ||
    '';
  if (bodyPref) return normalizeUiLanguage(bodyPref);

  const headerVal = readHeaderValue(req, UI_LANGUAGE_HEADER);
  if (headerVal) return normalizeUiLanguage(headerVal);

  const queryVal =
    (typeof req.query?.uiLanguage === 'string' && req.query.uiLanguage.trim()) ||
    (typeof req.query?.preferredLanguage === 'string' && req.query.preferredLanguage.trim()) ||
    '';
  if (queryVal) return normalizeUiLanguage(queryVal);

  if (req.uiLanguage) return normalizeUiLanguage(req.uiLanguage);
  return 'en';
}

export function getRequestUiLanguage(req?: LanguageRequestLike | null): UiLanguage {
  if (req?.uiLanguage) return normalizeUiLanguage(req.uiLanguage);
  return resolveRequestUiLanguage(req);
}

/**
 * Express middleware attaching normalized `req.uiLanguage` cleanly on every request.
 */
export function attachRequestUiLanguageMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  (req as RequestWithUiLanguage).uiLanguage = resolveRequestUiLanguage(req);
  next();
}

export type AiLanguageDirectiveScope =
  | 'chat_and_coaching'
  | 'script_and_content'
  | 'all_fields';

/**
 * Compact (`<= 220` chars) deterministic language directive for all AI Strategist,
 * Co-Pilot, Script Generation, and Pre-Flight Critic prompts.
 */
export function buildAiLanguageDirective(opts: {
  uiLanguage: UiLanguage | string;
  contentLanguage?: string | null;
  scope?: AiLanguageDirectiveScope;
}): string {
  const uiLang = normalizeUiLanguage(opts.uiLanguage);
  const uiMeta = getUiLanguageMeta(uiLang);
  const rawContent = String(opts.contentLanguage || '').trim();
  const hasExplicitContent =
    Boolean(rawContent) &&
    !/^(?:auto|all|any|default)$/i.test(rawContent);
  const contentLang = hasExplicitContent ? normalizeUiLanguage(rawContent) : uiLang;
  const contentMeta = getUiLanguageMeta(contentLang);
  const scope = opts.scope ?? 'all_fields';

  if (scope === 'all_fields' || !hasExplicitContent || contentLang === uiLang) {
    if (uiLang === 'en') {
      return '[LANG=English (en)] Write all user-visible fields natively in natural English.';
    }
    return `[LANG=${uiMeta.englishName} (${uiMeta.code})] Write ALL user-visible text & JSON fields natively in ${uiMeta.englishName} (${uiMeta.nativeName}) even if source Reels/schemas are English. Zero English leaks.`;
  }

  return `[LANG=UI:${uiMeta.englishName}|SCRIPT:${contentMeta.englishName}] Coaching, ideas, rationales & labels strictly in ${uiMeta.englishName}; final spoken dialogue & captions in ${contentMeta.englishName}.`;
}

/**
 * Concise (`<= 120` chars) end-of-prompt reinforcement placed right before generation
 * so English source Reels, niches, or JSON field names never pull the LLM back into English.
 */
export function buildAiLanguageFinalReminder(opts: {
  uiLanguage: UiLanguage | string;
  contentLanguage?: string | null;
  scope?: AiLanguageDirectiveScope;
}): string {
  const uiLang = normalizeUiLanguage(opts.uiLanguage);
  if (uiLang === 'en') return '';
  const uiMeta = getUiLanguageMeta(uiLang);
  const rawContent = String(opts.contentLanguage || '').trim();
  const hasExplicitContent = Boolean(rawContent) && !/^(?:auto|all|any|default)$/i.test(rawContent);
  const contentLang = hasExplicitContent ? normalizeUiLanguage(rawContent) : uiLang;
  const scope = opts.scope ?? 'all_fields';
  if (scope === 'script_and_content' && hasExplicitContent && contentLang !== uiLang) {
    const cMeta = getUiLanguageMeta(contentLang);
    return `FINAL REMINDER: Write coaching/titles/rationales in ${uiMeta.englishName} (${uiMeta.nativeName}); final script lines in ${cMeta.englishName}.`;
  }
  return `FINAL REMINDER: Respond 100% natively in ${uiMeta.englishName} (${uiMeta.nativeName}). Translate ideas, rationales & follow-ups — zero English bleed.`;
}

// Server-only 8-language templates for billing, credit, and rate-limit error codes (0 bytes added to frontend `/`)
const SERVER_ONLY_ERROR_TEMPLATES: Readonly<
  Record<UiLanguage, Readonly<Record<string, string>>>
> = {
  en: {
    BILLING_UNAVAILABLE: 'Billing service temporarily unavailable. Please try again.',
    STRIPE_NOT_CONFIGURED: 'Stripe billing is not configured on this server.',
    INVALID_CHECKOUT_PARAMETERS: 'Client-supplied price, amount, or credit overrides are not permitted.',
    INVALID_CHECKOUT_REQUEST: 'Invalid checkout request. Please select a valid plan or credit pack.',
    UNSUPPORTED_SUBSCRIPTION_PLAN: 'Unsupported subscription plan or billing interval.',
    UNSUPPORTED_BILLING_INTERVAL: 'Unsupported billing interval. Choose monthly or yearly.',
    BILLING_INTERVAL_CONFLICT: 'Billing interval "{{interval}}" conflicts with the selected plan.',
    UNSUPPORTED_TOPUP_PACK: 'Unsupported credit top-up pack.',
    STRIPE_PRICE_NOT_CONFIGURED: 'Stripe Price ID for "{{lookupKey}}" is not configured on this server.',
    STRIPE_CHECKOUT_URL_MISSING: 'Stripe did not return a hosted Checkout URL. Please try again.',
    NO_STRIPE_CUSTOMER: 'No billing profile found yet. Subscribe or buy a credit pack first.',
    STRIPE_PORTAL_URL_MISSING: 'Stripe did not return a Billing Portal URL. Please try again.',
    OWNER_ONLY: 'Forbidden: Owner billing telemetry access required.',
    ADMIN_TELEMETRY_FAILED: 'Failed to load admin billing telemetry.',
    BILLING_UNAUTHORIZED: 'Unauthorized: Sign in required.',
    INSUFFICIENT_CREDITS: 'Insufficient credits ({{remaining}} remaining, {{required}} required). Upgrade or add a credit pack to continue.',
    PLAN_UPGRADE_REQUIRED: 'Upgrade to {{requiredPlan}} to use this feature.',
    EMAIL_VERIFICATION_REQUIRED: 'Please verify your email address before using free credits.',
    TOO_MANY_FAILED_ATTEMPTS: 'Too many failed attempts in a short window. Please wait {{wait}} before trying again.',
    FAIR_USE_RATE_LIMITED: 'Hourly fair-use limit ({{limit}}/hr) reached for this helper. Try again shortly or upgrade.',
    RATE_LIMITED: 'Too many {{label}} requests right now — please wait {{wait}} and try again.',
    RATE_LIMITED_DAY: "You've reached today's {{label}} limit ({{limit}}/day). Try again in {{wait}}.",
    NO_CREDITS_CHARGED: 'No credits were charged.',
    GENERATION_FAILED_SHORT: 'Generation failed. Please try again.',
    IMAGE_REQUIRED: 'Upload or select a photo before running AI Art Director.',
    PAYLOAD_TOO_LARGE: 'Preview image exceeds maximum size (please resize under 768px JPEG).',
    INVALID_IMAGE_FORMAT: 'Unsupported image format. Please provide a JPEG, PNG, or WebP image.',
    INVALID_IMAGE_PAYLOAD: 'Image payload is empty or corrupted.',
    AI_ART_DIRECTOR_TIMEOUT: 'AI Art Director timed out. Please try again.',
    PROMPT_REQUIRED: 'Provide a visual prompt to generate an image.',
    STORYBOARD_FIELDS_REQUIRED: 'Provide cameraAndFraming, actionAndLighting, or visualCue to generate a storyboard frame.',
    AUTH_REQUIRED: 'Sign in or start a 30-minute guest session to use YouTuMax AI tools.',
    INVALID_INPUT: 'Please enter a message for Ask AI.',
    UPSTREAM_EMPTY: 'Ask AI returned an empty reply. Your brief is untouched — please retry.',
    COPILOT_GUEST_RATE_LIMITED: 'Guest preview limit reached ({{limit}} messages per 10 min). Sign in for higher limits or wait {{wait}}s.',
    COPILOT_FAIR_USE_LIMIT: 'You hit the Ask AI fair-use limit ({{limit}} messages per 10 min). Wait {{wait}}s and try again.',
    COPILOT_MESSAGE_REQUIRED: 'Type a question or click one of the contextual prompts.',
  },
  de: {
    BILLING_UNAVAILABLE: 'Der Abrechnungsdienst ist vorübergehend nicht verfügbar. Bitte versuche es erneut.',
    STRIPE_NOT_CONFIGURED: 'Die Stripe-Abrechnung ist auf diesem Server nicht konfiguriert.',
    INVALID_CHECKOUT_PARAMETERS: 'Vom Client übermittelte Preis-, Betrags- oder Credit-Änderungen sind nicht zulässig.',
    INVALID_CHECKOUT_REQUEST: 'Ungültige Checkout-Anfrage. Bitte wähle einen gültigen Tarif oder ein Credit-Paket.',
    UNSUPPORTED_SUBSCRIPTION_PLAN: 'Nicht unterstützter Abo-Tarif oder Abrechnungszeitraum.',
    UNSUPPORTED_BILLING_INTERVAL: 'Nicht unterstützter Abrechnungszeitraum. Wähle monatlich oder jährlich.',
    BILLING_INTERVAL_CONFLICT: 'Der Abrechnungszeitraum "{{interval}}" passt nicht zum gewählten Tarif.',
    UNSUPPORTED_TOPUP_PACK: 'Nicht unterstütztes Credit-Paket.',
    STRIPE_PRICE_NOT_CONFIGURED: 'Die Stripe-Preis-ID für "{{lookupKey}}" ist auf diesem Server noch nicht konfiguriert.',
    STRIPE_CHECKOUT_URL_MISSING: 'Stripe hat keine Checkout-URL zurückgegeben. Bitte versuche es erneut.',
    NO_STRIPE_CUSTOMER: 'Noch kein Abrechnungsprofil vorhanden. Schließe zuerst ein Abo ab oder kaufe ein Credit-Paket.',
    STRIPE_PORTAL_URL_MISSING: 'Stripe hat keine Abrechnungsportal-URL zurückgegeben. Bitte versuche es erneut.',
    OWNER_ONLY: 'Zugriff verweigert: Inhaber-Berechtigung für Abrechnungstelemetrie erforderlich.',
    ADMIN_TELEMETRY_FAILED: 'Abrechnungstelemetrie konnte nicht geladen werden.',
    BILLING_UNAUTHORIZED: 'Nicht autorisiert: Bitte melde dich an.',
    INSUFFICIENT_CREDITS: 'Nicht genügend Credits ({{remaining}} übrig, {{required}} benötigt). Upgrade deinen Tarif oder lade Credits nach.',
    PLAN_UPGRADE_REQUIRED: 'Upgrade auf {{requiredPlan}}, um diese Funktion zu nutzen.',
    EMAIL_VERIFICATION_REQUIRED: 'Bitte bestätige zuerst deine E-Mail-Adresse, um kostenlose Credits zu nutzen.',
    TOO_MANY_FAILED_ATTEMPTS: 'Zu viele fehlgeschlagene Versuche in kurzer Zeit. Bitte warte {{wait}} und versuche es erneut.',
    FAIR_USE_RATE_LIMITED: 'Stündliches Fair-Use-Limit ({{limit}}/Std.) für diesen Helfer erreicht. Versuche es bald erneut oder upgrade.',
    RATE_LIMITED: 'Zu viele {{label}}-Anfragen gerade — bitte warte {{wait}} und versuche es erneut.',
    RATE_LIMITED_DAY: 'Du hast das heutige {{label}}-Limit ({{limit}}/Tag) erreicht. Versuche es in {{wait}} erneut.',
    NO_CREDITS_CHARGED: 'Es wurden keine Credits abgezogen.',
    GENERATION_FAILED_SHORT: 'Generierung fehlgeschlagen. Bitte versuche es erneut.',
    IMAGE_REQUIRED: 'Lade zuerst ein Foto hoch oder wähle eines aus, bevor du den AI Art Director startest.',
    PAYLOAD_TOO_LARGE: 'Das Vorschaubild ist zu groß (bitte auf unter 768px JPEG verkleinern).',
    INVALID_IMAGE_FORMAT: 'Nicht unterstütztes Bildformat. Bitte verwende JPEG, PNG oder WebP.',
    INVALID_IMAGE_PAYLOAD: 'Die Bilddaten sind leer oder beschädigt.',
    AI_ART_DIRECTOR_TIMEOUT: 'Zeitüberschreitung beim AI Art Director. Bitte versuche es erneut.',
    PROMPT_REQUIRED: 'Gib einen visuellen Prompt ein, um ein Bild zu generieren.',
    STORYBOARD_FIELDS_REQUIRED: 'Gib Kamera/Framing, Aktion/Licht oder einen visuellen Hinweis an, um ein Storyboard-Frame zu generieren.',
    AUTH_REQUIRED: 'Melde dich an oder starte eine 30-minütige Gast-Sitzung, um YouTuMax KI-Tools zu nutzen.',
    INVALID_INPUT: 'Bitte gib eine Nachricht für den KI-Co-Piloten ein.',
    UPSTREAM_EMPTY: 'Der KI-Co-Pilot hat eine leere Antwort zurückgegeben. Dein Brief bleibt unverändert — bitte versuche es erneut.',
    COPILOT_GUEST_RATE_LIMITED: 'Gast-Vorschaulimit erreicht ({{limit}} Nachrichten pro 10 Min.). Melde dich für höhere Limits an oder warte {{wait}}s.',
    COPILOT_FAIR_USE_LIMIT: 'Fair-Use-Limit des KI-Co-Piloten erreicht ({{limit}} Nachrichten pro 10 Min.). Bitte warte {{wait}}s und versuche es erneut.',
    COPILOT_MESSAGE_REQUIRED: 'Gib eine Frage ein oder wähle einen der kontextbezogenen Prompts aus.',
  },
  ro: {
    BILLING_UNAVAILABLE: 'Serviciul de facturare este temporar indisponibil. Te rugăm să încerci din nou.',
    STRIPE_NOT_CONFIGURED: 'Facturarea Stripe nu este configurată pe acest server.',
    INVALID_CHECKOUT_PARAMETERS: 'Modificarea prețului, sumei sau creditelor din client nu este permisă.',
    INVALID_CHECKOUT_REQUEST: 'Cerere de checkout invalidă. Alege un plan sau un pachet de credite valid.',
    UNSUPPORTED_SUBSCRIPTION_PLAN: 'Plan de abonament sau interval de facturare nesuportat.',
    UNSUPPORTED_BILLING_INTERVAL: 'Interval de facturare nesuportat. Alege lunar sau anual.',
    BILLING_INTERVAL_CONFLICT: 'Intervalul "{{interval}}" nu corespunde planului selectat.',
    UNSUPPORTED_TOPUP_PACK: 'Pachet de credite nesuportat.',
    STRIPE_PRICE_NOT_CONFIGURED: 'Prețul Stripe pentru "{{lookupKey}}" nu este configurat încă pe server.',
    STRIPE_CHECKOUT_URL_MISSING: 'Stripe nu a returnat un link de plată. Te rugăm să încerci din nou.',
    NO_STRIPE_CUSTOMER: 'Nu există încă un profil de facturare. Abonează-te sau cumpără un pachet de credite mai întâi.',
    STRIPE_PORTAL_URL_MISSING: 'Stripe nu a returnat linkul portalului de facturare. Te rugăm să încerci din nou.',
    OWNER_ONLY: 'Acces interzis: este necesar rolul de proprietar pentru telemetria de facturare.',
    ADMIN_TELEMETRY_FAILED: 'Nu s-a putut încărca telemetria de facturare.',
    BILLING_UNAUTHORIZED: 'Neautorizat: autentificarea este necesară.',
    INSUFFICIENT_CREDITS: 'Credite insuficiente ({{remaining}} rămase, {{required}} necesare). Fă upgrade sau adaugă un pachet de credite.',
    PLAN_UPGRADE_REQUIRED: 'Treci la planul {{requiredPlan}} pentru a folosi această funcție.',
    EMAIL_VERIFICATION_REQUIRED: 'Confirmă adresa de e-mail înainte de a folosi creditele gratuite.',
    TOO_MANY_FAILED_ATTEMPTS: 'Prea multe încercări eșuate într-un timp scurt. Așteaptă {{wait}} și încearcă din nou.',
    FAIR_USE_RATE_LIMITED: 'Ai atins limita orară de utilizare echitabilă ({{limit}}/oră) pentru acest instrument. Încearcă din nou curând sau fă upgrade.',
    RATE_LIMITED: 'Prea multe cereri {{label}} acum — așteaptă {{wait}} și încearcă din nou.',
    RATE_LIMITED_DAY: 'Ai atins limita zilnică {{label}} ({{limit}}/zi). Încearcă din nou peste {{wait}}.',
    NO_CREDITS_CHARGED: 'Nu au fost consumate credite.',
    GENERATION_FAILED_SHORT: 'Generarea a eșuat. Te rugăm să încerci din nou.',
    IMAGE_REQUIRED: 'Încarcă sau selectează o fotografie înainte de a rula AI Art Director.',
    PAYLOAD_TOO_LARGE: 'Imaginea de previzualizare depășește dimensiunea maximă (redimensionează sub 768px JPEG).',
    INVALID_IMAGE_FORMAT: 'Format de imagine nesuportat. Folosește JPEG, PNG sau WebP.',
    INVALID_IMAGE_PAYLOAD: 'Datele imaginii sunt goale sau corupte.',
    AI_ART_DIRECTOR_TIMEOUT: 'AI Art Director a expirat. Te rugăm să încerci din nou.',
    PROMPT_REQUIRED: 'Introdu un prompt vizual pentru a genera o imagine.',
    STORYBOARD_FIELDS_REQUIRED: 'Adaugă încadrare, acțiune/iluminare sau indicație vizuală pentru a genera un cadru de storyboard.',
    AUTH_REQUIRED: 'Conectează-te sau pornește o sesiune de oaspete de 30 de minute pentru a folosi instrumentele AI YouTuMax.',
    INVALID_INPUT: 'Te rugăm să introduci un mesaj pentru Co-Pilotul AI.',
    UPSTREAM_EMPTY: 'Co-Pilotul AI a returnat un răspuns gol. Brief-ul tău a rămas neatins — încearcă din nou.',
    COPILOT_GUEST_RATE_LIMITED: 'Limita pentru oaspeți a fost atinsă ({{limit}} mesaje la 10 min). Conectează-te pentru limite mai mari sau așteaptă {{wait}}s.',
    COPILOT_FAIR_USE_LIMIT: 'Ai atins limita de utilizare echitabilă Ask AI ({{limit}} mesaje la 10 min). Așteaptă {{wait}}s și încearcă din nou.',
    COPILOT_MESSAGE_REQUIRED: 'Scrie o întrebare sau alege unul dintre prompturile sugerate.',
  },
  es: {
    BILLING_UNAVAILABLE: 'El servicio de facturación no está disponible temporalmente. Inténtalo de nuevo.',
    STRIPE_NOT_CONFIGURED: 'La facturación de Stripe no está configurada en este servidor.',
    INVALID_CHECKOUT_PARAMETERS: 'No se permite modificar precios, importes o créditos desde el cliente.',
    INVALID_CHECKOUT_REQUEST: 'Solicitud de pago no válida. Selecciona un plan o paquete de créditos válido.',
    UNSUPPORTED_SUBSCRIPTION_PLAN: 'Plan de suscripción o intervalo de facturación no compatible.',
    UNSUPPORTED_BILLING_INTERVAL: 'Intervalo de facturación no compatible. Elige mensual o anual.',
    BILLING_INTERVAL_CONFLICT: 'El intervalo "{{interval}}" no coincide con el plan elegido.',
    UNSUPPORTED_TOPUP_PACK: 'Paquete de recarga de créditos no compatible.',
    STRIPE_PRICE_NOT_CONFIGURED: 'El precio de Stripe para "{{lookupKey}}" aún no está configurado en el servidor.',
    STRIPE_CHECKOUT_URL_MISSING: 'Stripe no devolvió una URL de pago. Inténtalo de nuevo.',
    NO_STRIPE_CUSTOMER: 'Aún no hay perfil de facturación. Suscríbete o compra un paquete de créditos primero.',
    STRIPE_PORTAL_URL_MISSING: 'Stripe no devolvió la URL del portal de facturación. Inténtalo de nuevo.',
    OWNER_ONLY: 'Acceso denegado: se requiere permiso de propietario para la telemetría de facturación.',
    ADMIN_TELEMETRY_FAILED: 'No se pudo cargar la telemetría de facturación.',
    BILLING_UNAUTHORIZED: 'No autorizado: inicia sesión para continuar.',
    INSUFFICIENT_CREDITS: 'Créditos insuficientes ({{remaining}} disponibles, {{required}} necesarios). Mejora tu plan o añade créditos.',
    PLAN_UPGRADE_REQUIRED: 'Mejora al plan {{requiredPlan}} para usar esta función.',
    EMAIL_VERIFICATION_REQUIRED: 'Verifica tu correo electrónico antes de usar los créditos gratuitos.',
    TOO_MANY_FAILED_ATTEMPTS: 'Demasiados intentos fallidos en poco tiempo. Espera {{wait}} antes de reintentar.',
    FAIR_USE_RATE_LIMITED: 'Límite horario de uso justo ({{limit}}/h) alcanzado para este asistente. Reintenta pronto o mejora tu plan.',
    RATE_LIMITED: 'Demasiadas solicitudes de {{label}} ahora mismo — espera {{wait}} e inténtalo de nuevo.',
    RATE_LIMITED_DAY: 'Alcanzaste el límite diario de {{label}} ({{limit}}/día). Vuelve a intentarlo en {{wait}}.',
    NO_CREDITS_CHARGED: 'No se descontaron créditos.',
    GENERATION_FAILED_SHORT: 'Error al generar. Inténtalo de nuevo.',
    IMAGE_REQUIRED: 'Sube o selecciona una foto antes de ejecutar AI Art Director.',
    PAYLOAD_TOO_LARGE: 'La imagen de vista previa supera el tamaño máximo (redimensiona por debajo de 768px JPEG).',
    INVALID_IMAGE_FORMAT: 'Formato de imagen no compatible. Usa JPEG, PNG o WebP.',
    INVALID_IMAGE_PAYLOAD: 'Los datos de la imagen están vacíos o dañados.',
    AI_ART_DIRECTOR_TIMEOUT: 'AI Art Director agotó el tiempo de espera. Inténtalo de nuevo.',
    PROMPT_REQUIRED: 'Escribe un prompt visual para generar una imagen.',
    STORYBOARD_FIELDS_REQUIRED: 'Indica encuadre, acción/iluminación o referencia visual para generar un fotograma de storyboard.',
    AUTH_REQUIRED: 'Inicia sesión o comienza una sesión de invitado de 30 minutos para usar las herramientas IA de YouTuMax.',
    INVALID_INPUT: 'Escribe un mensaje para el Copiloto IA.',
    UPSTREAM_EMPTY: 'El Copiloto IA devolvió una respuesta vacía. Tu brief está intacto — vuelve a intentarlo.',
    COPILOT_GUEST_RATE_LIMITED: 'Límite de invitado alcanzado ({{limit}} mensajes cada 10 min). Inicia sesión para ampliar el límite o espera {{wait}}s.',
    COPILOT_FAIR_USE_LIMIT: 'Alcanzaste el límite de uso justo del Copiloto IA ({{limit}} mensajes cada 10 min). Espera {{wait}}s e inténtalo de nuevo.',
    COPILOT_MESSAGE_REQUIRED: 'Escribe una pregunta o haz clic en uno de los prompts contextuales.',
  },
  fr: {
    BILLING_UNAVAILABLE: 'Le service de facturation est temporairement indisponible. Veuillez réessayer.',
    STRIPE_NOT_CONFIGURED: 'La facturation Stripe n’est pas configurée sur ce serveur.',
    INVALID_CHECKOUT_PARAMETERS: 'Les modifications de prix, de montant ou de crédits côté client ne sont pas autorisées.',
    INVALID_CHECKOUT_REQUEST: 'Demande de paiement invalide. Sélectionnez une offre ou un pack de crédits valide.',
    UNSUPPORTED_SUBSCRIPTION_PLAN: 'Offre d’abonnement ou cycle de facturation non pris en charge.',
    UNSUPPORTED_BILLING_INTERVAL: 'Cycle de facturation non pris en charge. Choisissez mensuel ou annuel.',
    BILLING_INTERVAL_CONFLICT: 'Le cycle « {{interval}} » ne correspond pas à l’offre sélectionnée.',
    UNSUPPORTED_TOPUP_PACK: 'Pack de recharge de crédits non pris en charge.',
    STRIPE_PRICE_NOT_CONFIGURED: 'Le tarif Stripe pour « {{lookupKey}} » n’est pas encore configuré sur le serveur.',
    STRIPE_CHECKOUT_URL_MISSING: 'Stripe n’a pas renvoyé d’URL de paiement. Veuillez réessayer.',
    NO_STRIPE_CUSTOMER: 'Aucun profil de facturation trouvé. Abonnez-vous ou achetez d’abord un pack de crédits.',
    STRIPE_PORTAL_URL_MISSING: 'Stripe n’a pas renvoyé l’URL du portail de facturation. Veuillez réessayer.',
    OWNER_ONLY: 'Accès refusé : autorisation propriétaire requise pour la télémétrie de facturation.',
    ADMIN_TELEMETRY_FAILED: 'Impossible de charger la télémétrie de facturation.',
    BILLING_UNAUTHORIZED: 'Non autorisé : connexion requise.',
    INSUFFICIENT_CREDITS: 'Crédits insuffisants ({{remaining}} restants, {{required}} requis). Passez à une offre supérieure ou ajoutez des crédits.',
    PLAN_UPGRADE_REQUIRED: 'Passez au forfait {{requiredPlan}} pour utiliser cette fonctionnalité.',
    EMAIL_VERIFICATION_REQUIRED: 'Veuillez vérifier votre adresse e-mail avant d’utiliser les crédits gratuits.',
    TOO_MANY_FAILED_ATTEMPTS: 'Trop de tentatives échouées en peu de temps. Patientez {{wait}} avant de réessayer.',
    FAIR_USE_RATE_LIMITED: 'Limite horaire d’utilisation équitable ({{limit}}/h) atteinte pour cet outil. Réessayez bientôt ou passez à un forfait supérieur.',
    RATE_LIMITED: 'Trop de requêtes {{label}} en ce moment — patientez {{wait}} puis réessayez.',
    RATE_LIMITED_DAY: 'Vous avez atteint la limite quotidienne de {{label}} ({{limit}}/jour). Réessayez dans {{wait}}.',
    NO_CREDITS_CHARGED: 'Aucun crédit n’a été débité.',
    GENERATION_FAILED_SHORT: 'Échec de la génération. Veuillez réessayer.',
    IMAGE_REQUIRED: 'Importez ou sélectionnez une photo avant de lancer AI Art Director.',
    PAYLOAD_TOO_LARGE: 'L’image d’aperçu dépasse la taille maximale (réduisez sous 768px JPEG).',
    INVALID_IMAGE_FORMAT: 'Format d’image non pris en charge. Fournissez une image JPEG, PNG ou WebP.',
    INVALID_IMAGE_PAYLOAD: 'Les données de l’image sont vides ou corrompues.',
    AI_ART_DIRECTOR_TIMEOUT: 'Délai dépassé pour AI Art Director. Veuillez réessayer.',
    PROMPT_REQUIRED: 'Saisissez un prompt visuel pour générer une image.',
    STORYBOARD_FIELDS_REQUIRED: 'Indiquez le cadrage, l’action/éclairage ou un repère visuel pour générer une vignette de storyboard.',
    AUTH_REQUIRED: 'Connectez-vous ou lancez une session invité de 30 minutes pour utiliser les outils IA YouTuMax.',
    INVALID_INPUT: 'Veuillez saisir un message pour le Copilote IA.',
    UPSTREAM_EMPTY: 'Le Copilote IA a renvoyé une réponse vide. Votre brief est intact — veuillez réessayer.',
    COPILOT_GUEST_RATE_LIMITED: 'Limite d’aperçu invité atteinte ({{limit}} messages par 10 min). Connectez-vous pour plus de capacité ou patientez {{wait}}s.',
    COPILOT_FAIR_USE_LIMIT: 'Limite d’utilisation équitable du Copilote IA atteinte ({{limit}} messages par 10 min). Patientez {{wait}}s puis réessayez.',
    COPILOT_MESSAGE_REQUIRED: 'Saisissez une question ou cliquez sur l’un des prompts contextuels.',
  },
  it: {
    BILLING_UNAVAILABLE: 'Il servizio di fatturazione è temporaneamente non disponibile. Riprova.',
    STRIPE_NOT_CONFIGURED: 'La fatturazione Stripe non è configurata su questo server.',
    INVALID_CHECKOUT_PARAMETERS: 'Non è consentito sovrascrivere prezzi, importi o crediti dal client.',
    INVALID_CHECKOUT_REQUEST: 'Richiesta di checkout non valida. Seleziona un piano o un pacchetto crediti valido.',
    UNSUPPORTED_SUBSCRIPTION_PLAN: 'Piano di abbonamento o intervallo di fatturazione non supportato.',
    UNSUPPORTED_BILLING_INTERVAL: 'Intervallo di fatturazione non supportato. Scegli mensile o annuale.',
    BILLING_INTERVAL_CONFLICT: 'L’intervallo "{{interval}}" non corrisponde al piano selezionato.',
    UNSUPPORTED_TOPUP_PACK: 'Pacchetto di ricarica crediti non supportato.',
    STRIPE_PRICE_NOT_CONFIGURED: 'Il prezzo Stripe per "{{lookupKey}}" non è ancora configurato sul server.',
    STRIPE_CHECKOUT_URL_MISSING: 'Stripe non ha restituito un URL di pagamento. Riprova.',
    NO_STRIPE_CUSTOMER: 'Nessun profilo di fatturazione trovato. Abbonati o acquista prima un pacchetto crediti.',
    STRIPE_PORTAL_URL_MISSING: 'Stripe non ha restituito l’URL del portale di fatturazione. Riprova.',
    OWNER_ONLY: 'Accesso negato: privilegi proprietario richiesti per la telemetria di fatturazione.',
    ADMIN_TELEMETRY_FAILED: 'Impossibile caricare la telemetria di fatturazione.',
    BILLING_UNAUTHORIZED: 'Non autorizzato: accedi per continuare.',
    INSUFFICIENT_CREDITS: 'Crediti insufficienti ({{remaining}} residui, {{required}} richiesti). Passa a un piano superiore o aggiungi crediti.',
    PLAN_UPGRADE_REQUIRED: 'Passa al piano {{requiredPlan}} per usare questa funzione.',
    EMAIL_VERIFICATION_REQUIRED: 'Verifica il tuo indirizzo email prima di usare i crediti gratuiti.',
    TOO_MANY_FAILED_ATTEMPTS: 'Troppi tentativi falliti in poco tempo. Attendi {{wait}} prima di riprovare.',
    FAIR_USE_RATE_LIMITED: 'Limite orario di utilizzo equo ({{limit}}/ora) raggiunto per questo strumento. Riprova tra poco o fai upgrade.',
    RATE_LIMITED: 'Troppe richieste per {{label}} in questo momento — attendi {{wait}} e riprova.',
    RATE_LIMITED_DAY: 'Hai raggiunto il limite giornaliero di {{label}} ({{limit}}/giorno). Riprova tra {{wait}}.',
    NO_CREDITS_CHARGED: 'Nessun credito è stato addebitato.',
    GENERATION_FAILED_SHORT: 'Generazione non riuscita. Riprova.',
    IMAGE_REQUIRED: 'Carica o seleziona una foto prima di avviare AI Art Director.',
    PAYLOAD_TOO_LARGE: 'L’immagine di anteprima supera la dimensione massima (ridimensiona sotto 768px JPEG).',
    INVALID_IMAGE_FORMAT: 'Formato immagine non supportato. Usa JPEG, PNG o WebP.',
    INVALID_IMAGE_PAYLOAD: 'I dati dell’immagine sono vuoti o danneggiati.',
    AI_ART_DIRECTOR_TIMEOUT: 'Timeout di AI Art Director. Riprova.',
    PROMPT_REQUIRED: 'Inserisci un prompt visivo per generare un’immagine.',
    STORYBOARD_FIELDS_REQUIRED: 'Indica inquadratura, azione/luci o nota visiva per generare un fotogramma storyboard.',
    AUTH_REQUIRED: 'Accedi o avvia una sessione ospite di 30 minuti per utilizzare gli strumenti IA di YouTuMax.',
    INVALID_INPUT: 'Inserisci un messaggio per il Co-Pilota IA.',
    UPSTREAM_EMPTY: 'Il Co-Pilota IA ha restituito una risposta vuota. Il tuo brief è intatto — riprova.',
    COPILOT_GUEST_RATE_LIMITED: 'Limite ospite raggiunto ({{limit}} messaggi ogni 10 min). Accedi per limiti maggiori o attendi {{wait}}s.',
    COPILOT_FAIR_USE_LIMIT: 'Hai raggiunto il limite di utilizzo equo del Co-Pilota IA ({{limit}} messaggi ogni 10 min). Attendi {{wait}}s e riprova.',
    COPILOT_MESSAGE_REQUIRED: 'Scrivi una domanda o clicca uno dei prompt contestuali.',
  },
  pt: {
    BILLING_UNAVAILABLE: 'Serviço de cobrança temporariamente indisponível. Tente novamente.',
    STRIPE_NOT_CONFIGURED: 'A cobrança via Stripe não está configurada neste servidor.',
    INVALID_CHECKOUT_PARAMETERS: 'Não é permitido alterar preço, valor ou créditos pelo cliente.',
    INVALID_CHECKOUT_REQUEST: 'Solicitação de checkout inválida. Escolha um plano ou pacote de créditos válido.',
    UNSUPPORTED_SUBSCRIPTION_PLAN: 'Plano de assinatura ou intervalo de cobrança não suportado.',
    UNSUPPORTED_BILLING_INTERVAL: 'Intervalo de cobrança não suportado. Escolha mensal ou anual.',
    BILLING_INTERVAL_CONFLICT: 'O intervalo "{{interval}}" não corresponde ao plano selecionado.',
    UNSUPPORTED_TOPUP_PACK: 'Pacote de recarga de créditos não suportado.',
    STRIPE_PRICE_NOT_CONFIGURED: 'O preço do Stripe para "{{lookupKey}}" ainda não está configurado no servidor.',
    STRIPE_CHECKOUT_URL_MISSING: 'O Stripe não retornou uma URL de pagamento. Tente novamente.',
    NO_STRIPE_CUSTOMER: 'Nenhum perfil de cobrança encontrado ainda. Assine um plano ou compre um pacote de créditos primeiro.',
    STRIPE_PORTAL_URL_MISSING: 'O Stripe não retornou a URL do portal de cobrança. Tente novamente.',
    OWNER_ONLY: 'Acesso negado: permissão de proprietário necessária para a telemetria de cobrança.',
    ADMIN_TELEMETRY_FAILED: 'Não foi possível carregar a telemetria de cobrança.',
    BILLING_UNAUTHORIZED: 'Não autorizado: faça login para continuar.',
    INSUFFICIENT_CREDITS: 'Créditos insuficientes ({{remaining}} restantes, {{required}} necessários). Faça upgrade ou adicione um pacote de créditos.',
    PLAN_UPGRADE_REQUIRED: 'Faça upgrade para o plano {{requiredPlan}} para usar este recurso.',
    EMAIL_VERIFICATION_REQUIRED: 'Confirme seu e-mail antes de usar créditos gratuitos.',
    TOO_MANY_FAILED_ATTEMPTS: 'Muitas tentativas com falha em pouco tempo. Aguarde {{wait}} antes de tentar novamente.',
    FAIR_USE_RATE_LIMITED: 'Limite horário de uso justo ({{limit}}/h) atingido para este recurso. Tente novamente em breve ou faça upgrade.',
    RATE_LIMITED: 'Muitas solicitações de {{label}} agora — aguarde {{wait}} e tente novamente.',
    RATE_LIMITED_DAY: 'Você atingiu o limite diário de {{label}} ({{limit}}/dia). Tente novamente em {{wait}}.',
    NO_CREDITS_CHARGED: 'Nenhum crédito foi cobrado.',
    GENERATION_FAILED_SHORT: 'Falha na geração. Tente novamente.',
    IMAGE_REQUIRED: 'Envie ou selecione uma foto antes de executar o AI Art Director.',
    PAYLOAD_TOO_LARGE: 'A imagem de prévia excede o tamanho máximo (redimensione abaixo de 768px JPEG).',
    INVALID_IMAGE_FORMAT: 'Formato de imagem não suportado. Use JPEG, PNG ou WebP.',
    INVALID_IMAGE_PAYLOAD: 'Os dados da imagem estão vazios ou corrompidos.',
    AI_ART_DIRECTOR_TIMEOUT: 'O AI Art Director atingiu o tempo limite. Tente novamente.',
    PROMPT_REQUIRED: 'Informe um prompt visual para gerar uma imagem.',
    STORYBOARD_FIELDS_REQUIRED: 'Informe enquadramento, ação/iluminação ou referência visual para gerar um quadro de storyboard.',
    AUTH_REQUIRED: 'Entre ou inicie uma sessão de convidado de 30 minutos para usar as ferramentas IA do YouTuMax.',
    INVALID_INPUT: 'Digite uma mensagem para o Copiloto IA.',
    UPSTREAM_EMPTY: 'O Copiloto IA retornou uma resposta vazia. Seu brief permanece intacto — tente novamente.',
    COPILOT_GUEST_RATE_LIMITED: 'Limite de convidado atingido ({{limit}} mensagens a cada 10 min). Faça login para limites maiores ou aguarde {{wait}}s.',
    COPILOT_FAIR_USE_LIMIT: 'Você atingiu o limite de uso justo do Copiloto IA ({{limit}} mensagens a cada 10 min). Aguarde {{wait}}s e tente novamente.',
    COPILOT_MESSAGE_REQUIRED: 'Digite uma pergunta ou clique em um dos prompts contextuais.',
  },
  ru: {
    BILLING_UNAVAILABLE: 'Сервис оплаты временно недоступен. Попробуйте ещё раз.',
    STRIPE_NOT_CONFIGURED: 'Оплата через Stripe не настроена на этом сервере.',
    INVALID_CHECKOUT_PARAMETERS: 'Переопределение цены, суммы или кредитов на стороне клиента запрещено.',
    INVALID_CHECKOUT_REQUEST: 'Некорректный запрос оплаты. Выберите действительный тариф или пакет кредитов.',
    UNSUPPORTED_SUBSCRIPTION_PLAN: 'Неподдерживаемый тариф подписки или период оплаты.',
    UNSUPPORTED_BILLING_INTERVAL: 'Неподдерживаемый период оплаты. Выберите помесячный или годовой.',
    BILLING_INTERVAL_CONFLICT: 'Период оплаты «{{interval}}» не соответствует выбранному тарифу.',
    UNSUPPORTED_TOPUP_PACK: 'Неподдерживаемый пакет пополнения кредитов.',
    STRIPE_PRICE_NOT_CONFIGURED: 'Цена Stripe для «{{lookupKey}}» ещё не настроена на сервере.',
    STRIPE_CHECKOUT_URL_MISSING: 'Stripe не вернул ссылку на оплату. Попробуйте ещё раз.',
    NO_STRIPE_CUSTOMER: 'Платёжный профиль ещё не создан. Сначала оформите подписку или купите пакет кредитов.',
    STRIPE_PORTAL_URL_MISSING: 'Stripe не вернул ссылку на платёжный портал. Попробуйте ещё раз.',
    OWNER_ONLY: 'Доступ запрещён: требуется доступ владельца к биллинговой телеметрии.',
    ADMIN_TELEMETRY_FAILED: 'Не удалось загрузить биллинговую телеметрию.',
    BILLING_UNAUTHORIZED: 'Не авторизовано: выполните вход.',
    INSUFFICIENT_CREDITS: 'Недостаточно кредитов (осталось {{remaining}}, нужно {{required}}). Обновите тариф или докупите пакет кредитов.',
    PLAN_UPGRADE_REQUIRED: 'Перейдите на тариф {{requiredPlan}}, чтобы использовать эту функцию.',
    EMAIL_VERIFICATION_REQUIRED: 'Подтвердите адрес электронной почты перед использованием бесплатных кредитов.',
    TOO_MANY_FAILED_ATTEMPTS: 'Слишком много неудачных попыток за короткое время. Подождите {{wait}} и попробуйте снова.',
    FAIR_USE_RATE_LIMITED: 'Достигнут часовой лимит честного использования ({{limit}}/ч) для этого инструмента. Повторите позже или обновите тариф.',
    RATE_LIMITED: 'Слишком много запросов к «{{label}}» прямо сейчас — подождите {{wait}} и попробуйте снова.',
    RATE_LIMITED_DAY: 'Достигнут дневной лимит «{{label}}» ({{limit}}/день). Повторите попытку через {{wait}}.',
    NO_CREDITS_CHARGED: 'Кредиты не списаны.',
    GENERATION_FAILED_SHORT: 'Не удалось выполнить генерацию. Попробуйте ещё раз.',
    IMAGE_REQUIRED: 'Загрузите или выберите фото перед запуском AI Art Director.',
    PAYLOAD_TOO_LARGE: 'Превью-изображение слишком большое (уменьшите до 768px JPEG).',
    INVALID_IMAGE_FORMAT: 'Неподдерживаемый формат изображения. Используйте JPEG, PNG или WebP.',
    INVALID_IMAGE_PAYLOAD: 'Данные изображения пусты или повреждены.',
    AI_ART_DIRECTOR_TIMEOUT: 'Превышено время ожидания AI Art Director. Попробуйте ещё раз.',
    PROMPT_REQUIRED: 'Введите визуальный промпт для генерации изображения.',
    STORYBOARD_FIELDS_REQUIRED: 'Укажите ракурс/кадр, действие/свет или визуальную заметку для генерации кадра раскадровки.',
    AUTH_REQUIRED: 'Войдите или запустите гостевую сессию на 30 минут, чтобы использовать ИИ-инструменты YouTuMax.',
    INVALID_INPUT: 'Введите сообщение для AI-Копилота.',
    UPSTREAM_EMPTY: 'AI-Копилот вернул пустой ответ. Ваш бриф не изменился — попробуйте ещё раз.',
    COPILOT_GUEST_RATE_LIMITED: 'Достигнут гостевой лимит ({{limit}} сообщений за 10 мин). Войдите в аккаунт или подождите {{wait}} с.',
    COPILOT_FAIR_USE_LIMIT: 'Достигнут лимит честного использования AI-Копилота ({{limit}} сообщений за 10 мин). Подождите {{wait}} с и повторите попытку.',
    COPILOT_MESSAGE_REQUIRED: 'Введите вопрос или выберите одну из быстрых подсказок.',
  },
};

const AI_RATE_LIMIT_BUCKET_LABELS: Readonly<
  Record<UiLanguage, Readonly<Record<string, string>>>
> = {
  en: {
    brief_copilot: 'Ask AI Co-Pilot',
    preflight_audit: 'Pre-Flight Check',
    global_agent: 'Global AI Agent',
  },
  de: {
    brief_copilot: 'AI Co-Pilot',
    preflight_audit: 'Pre-Flight-Check',
    global_agent: 'Globaler AI-Agent',
  },
  ro: {
    brief_copilot: 'Co-Pilot AI',
    preflight_audit: 'Verificare Pre-Flight',
    global_agent: 'Agent AI Global',
  },
  es: {
    brief_copilot: 'Copiloto IA',
    preflight_audit: 'Revisión Pre-Flight',
    global_agent: 'Agente IA Global',
  },
  fr: {
    brief_copilot: 'Copilote IA',
    preflight_audit: 'Contrôle Pre-Flight',
    global_agent: 'Agent IA Global',
  },
  it: {
    brief_copilot: 'Co-Pilota IA',
    preflight_audit: 'Controllo Pre-Flight',
    global_agent: 'Agente IA Globale',
  },
  pt: {
    brief_copilot: 'Copiloto IA',
    preflight_audit: 'Revisão Pre-Flight',
    global_agent: 'Agente IA Global',
  },
  ru: {
    brief_copilot: 'AI-Копилот',
    preflight_audit: 'Предполётная проверка',
    global_agent: 'Глобальный AI-агент',
  },
};

export function localizeRateLimitBucketLabel(
  bucket: string,
  uiLanguage: UiLanguage | string = 'en',
  fallbackLabel?: string
): string {
  const lang = normalizeUiLanguage(uiLanguage);
  return (
    AI_RATE_LIMIT_BUCKET_LABELS[lang]?.[bucket] ??
    AI_RATE_LIMIT_BUCKET_LABELS.en[bucket] ??
    fallbackLabel ??
    bucket
  );
}

// Lazy disk cache for server-side localized error messages from `src/i18n/locales/{lang}/common.json`
const commonDictDiskCache = new Map<UiLanguage, TranslationDict>();

function loadCommonDictFromDisk(lang: UiLanguage): TranslationDict {
  const normalized = normalizeUiLanguage(lang);
  const cached = commonDictDiskCache.get(normalized);
  if (cached) return cached;

  try {
    const fileUrl = new URL(`../src/i18n/locales/${normalized}/common.json`, import.meta.url);
    const parsed = JSON.parse(fs.readFileSync(fileUrl, 'utf8')) as TranslationDict;
    commonDictDiskCache.set(normalized, parsed);
    return parsed;
  } catch {
    if (normalized !== 'en') {
      return loadCommonDictFromDisk('en');
    }
    return {};
  }
}

export interface LocalizedServerErrorPayload {
  ok: false;
  code: string;
  params?: TranslationParams;
  error: string;
}

/**
 * Localizes standardized server error responses (`{ ok: false, code, params, error }`)
 * using server-only 8-language templates first (0 bytes added to frontend `/`),
 * then `src/i18n/locales/{lang}/common.json`, with safe English fallback.
 */
export function localizeServerError(
  code: string,
  uiLanguage: UiLanguage | string,
  fallbackEn: string,
  params?: TranslationParams
): LocalizedServerErrorPayload {
  const lang = normalizeUiLanguage(uiLanguage);
  const serverLangTemplate = SERVER_ONLY_ERROR_TEMPLATES[lang]?.[code];
  const serverEnTemplate = SERVER_ONLY_ERROR_TEMPLATES.en?.[code];

  if (serverLangTemplate || serverEnTemplate) {
    const resolvedServer = tFromDict(
      lang,
      serverLangTemplate ? { [code]: serverLangTemplate } : {},
      code,
      params,
      serverEnTemplate ? { [code]: serverEnTemplate } : undefined
    );
    const finalError = resolvedServer && resolvedServer !== code ? resolvedServer : fallbackEn;
    return {
      ok: false,
      code,
      ...(params && Object.keys(params).length > 0 ? { params } : {}),
      error: finalError,
    };
  }

  const key = `errors.${code}`;
  const dict = loadCommonDictFromDisk(lang);
  const enDict = lang === 'en' ? dict : loadCommonDictFromDisk('en');
  const resolved = tFromDict(lang, dict, key, params, enDict);
  const finalError = resolved && resolved !== key ? resolved : fallbackEn;
  return {
    ok: false,
    code,
    ...(params && Object.keys(params).length > 0 ? { params } : {}),
    error: finalError,
  };
}

export type PreFlightVetoCode =
  | 'HOOK_LE_4'
  | 'BRIDGE_LE_4'
  | 'FUNNEL_LE_3'
  | 'AXIS_LE_3'
  | 'PACING_OVERFLOW_25';

const PREFLIGHT_VETO_LABELS: Readonly<
  Record<UiLanguage, Readonly<Record<PreFlightVetoCode, string>>>
> = {
  en: {
    HOOK_LE_4: 'HARD_VETO: Hook <= 4',
    BRIDGE_LE_4: 'HARD_VETO: Bridge 3-7s <= 4',
    FUNNEL_LE_3: 'HARD_VETO: Funnel/Trust <= 3',
    AXIS_LE_3: 'HARD_VETO: Axis <= 3',
    PACING_OVERFLOW_25: 'HARD_VETO: Pacing Overflow >25%',
  },
  de: {
    HOOK_LE_4: 'STOPP-VETO: Hook <= 4',
    BRIDGE_LE_4: 'STOPP-VETO: Brücke 3–7s <= 4',
    FUNNEL_LE_3: 'STOPP-VETO: Funnel/Vertrauen <= 3',
    AXIS_LE_3: 'STOPP-VETO: Kriterium <= 3',
    PACING_OVERFLOW_25: 'STOPP-VETO: Sprechtempo >25% über Ziel',
  },
  ro: {
    HOOK_LE_4: 'VETO_DUR: Hook <= 4',
    BRIDGE_LE_4: 'VETO_DUR: Tranziție 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_DUR: Funnel/Încredere <= 3',
    AXIS_LE_3: 'VETO_DUR: Criteriu <= 3',
    PACING_OVERFLOW_25: 'VETO_DUR: Ritm depășit cu >25%',
  },
  es: {
    HOOK_LE_4: 'VETO_DURO: Gancho <= 4',
    BRIDGE_LE_4: 'VETO_DURO: Puente 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_DURO: Embudo/Confianza <= 3',
    AXIS_LE_3: 'VETO_DURO: Criterio <= 3',
    PACING_OVERFLOW_25: 'VETO_DURO: Ritmo excedido >25%',
  },
  fr: {
    HOOK_LE_4: 'VETO_STRICT : Accroche <= 4',
    BRIDGE_LE_4: 'VETO_STRICT : Transition 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_STRICT : Funnel/Confiance <= 3',
    AXIS_LE_3: 'VETO_STRICT : Critère <= 3',
    PACING_OVERFLOW_25: 'VETO_STRICT : Débit dépassé >25%',
  },
  it: {
    HOOK_LE_4: 'VETO_NETTO: Hook <= 4',
    BRIDGE_LE_4: 'VETO_NETTO: Ponte 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_NETTO: Funnel/Fiducia <= 3',
    AXIS_LE_3: 'VETO_NETTO: Criterio <= 3',
    PACING_OVERFLOW_25: 'VETO_NETTO: Ritmo oltre il +25%',
  },
  pt: {
    HOOK_LE_4: 'VETO_RIGOROSO: Gancho <= 4',
    BRIDGE_LE_4: 'VETO_RIGOROSO: Ponte 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_RIGOROSO: Funil/Confiança <= 3',
    AXIS_LE_3: 'VETO_RIGOROSO: Critério <= 3',
    PACING_OVERFLOW_25: 'VETO_RIGOROSO: Ritmo acima de +25%',
  },
  ru: {
    HOOK_LE_4: 'ЖЁСТКОЕ_ВЕТО: Хук <= 4',
    BRIDGE_LE_4: 'ЖЁСТКОЕ_ВЕТО: Связка 3–7с <= 4',
    FUNNEL_LE_3: 'ЖЁСТКОЕ_ВЕТО: Воронка/Доверие <= 3',
    AXIS_LE_3: 'ЖЁСТКОЕ_ВЕТО: Критерий <= 3',
    PACING_OVERFLOW_25: 'ЖЁСТКОЕ_ВЕТО: Перегруз темпа >25%',
  },
};

export function localizePreFlightVeto(
  code: PreFlightVetoCode,
  uiLanguage: UiLanguage | string = 'en'
): string {
  const lang = normalizeUiLanguage(uiLanguage);
  return PREFLIGHT_VETO_LABELS[lang]?.[code] ?? PREFLIGHT_VETO_LABELS.en[code];
}
