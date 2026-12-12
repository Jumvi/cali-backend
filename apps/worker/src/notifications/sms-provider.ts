/** Fournisseur SMS (dossier §12 : deux fournisseurs RDC, un en secours, à brancher). */
export interface SmsProvider {
  readonly name: string;
  send(to: string, text: string): Promise<void>;
}

export const SMS_PROVIDER = Symbol("SMS_PROVIDER");
