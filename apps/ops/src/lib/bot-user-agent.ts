/**
 * Is this user agent a crawler or a link-preview fetcher? (S18-T02, C39.) Copied from the website's
 * apps/web/src/lib/bot-user-agent.ts (never imported: Ops does not depend on apps/web), with the fetchers that
 * open a client link before a person does: mail scanners (Outlook Safe Links, Office link previews, Google's
 * safety check) and chat previews (WhatsApp, Slack, Telegram, LinkedIn, Skype). A client page records an open
 * only for a person, never for these.
 *
 * An explicit list plus the `(compatible; …bot` convention, rather than a bare /bot/, which also matches real
 * phones (the CUBOT Android range).
 */
const BOT_UA =
  /googlebot|google-inspectiontool|googleother|storebot-google|adsbot|mediapartners-google|apis-google|feedfetcher|google-safety|bingbot|bingpreview|adidxbot|slurp|duckduckbot|baiduspider|yandex(bot|images|metrika)|applebot|petalbot|ahrefsbot|semrushbot|mj12bot|dotbot|rogerbot|screaming frog|gptbot|oai-searchbot|chatgpt-user|claudebot|claude-user|anthropic-ai|perplexitybot|ccbot|bytespider|amazonbot|facebookexternalhit|meta-externalagent|twitterbot|linkedinbot|slackbot|slack-imgproxy|discordbot|telegrambot|whatsapp|skypeuripreview|microsoft office|ms-office|msoffice|outlook-ios|headlesschrome|chrome-lighthouse|crawler|spider|preview|compatible;[^)]*bot/i

export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  return Boolean(userAgent) && BOT_UA.test(userAgent as string)
}
