const WORDING: Record<string, string> = {
  en: 'How we handle your data',
  fr: 'Comment nous traitons vos données',
  nl: 'Hoe wij met uw gegevens omgaan',
  de: 'Wie wir mit Ihren Daten umgehen',
};

type Body = { text?: string; html?: string };

/** Every email links to the privacy policy, in the email's language. */
export function withPrivacyFooter(mail: Body, language?: string | null): Body {
  const words = WORDING[(language ?? '').slice(0, 2)] ?? WORDING.en;
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3010';
  const url = `${frontendUrl}/privacy`;
  return {
    text: mail.text === undefined ? undefined : `${mail.text}\n\n--\n${words}: ${url}`,
    html:
      mail.html === undefined
        ? undefined
        : `${mail.html}<p style="margin-top:24px;font-size:12px"><a href="${url}" style="color:#6b7280">${words}</a></p>`,
  };
}
