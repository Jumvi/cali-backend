/** Fournisseur SMS (dossier §12 : deux fournisseurs RDC, un en secours, à brancher). */
export interface SmsProvider {
  readonly name: string;
  send(to: string, text: string): Promise<void>;
}

export const SMS_PROVIDER = Symbol("SMS_PROVIDER");

export type SmsTemplate = "otp";

/** Textes des SMS. Gardés courts (1 SMS = 160 caractères GSM-7). */
const templates: Record<SmsTemplate, (data: Record<string, string>) => string> = {
  otp: (data) =>
    `CaliEnglish : votre code est ${data.code ?? ""}. Valable 5 minutes. Ne le partagez avec personne.`,
};

export function renderSms(template: SmsTemplate, data: Record<string, string>): string {
  return templates[template](data);
}
