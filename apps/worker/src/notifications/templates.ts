import type { NotificationJob } from "@cali/contracts";

export interface Message {
  subject: string;
  text: string;
}

/** Textes des messages. SMS : 160 caractères GSM-7 au plus ; les liens partent par e-mail. */
export function render(job: Pick<NotificationJob, "template" | "data">): Message {
  // `template` et `data` vont toujours ensemble (type NotificationJob).
  const message = job as NotificationJob;
  switch (message.template) {
    case "otp":
      return {
        subject: "Votre code CaliEnglish",
        text: `CaliEnglish : votre code est ${message.data.code}. Valable 5 minutes. Ne le partagez avec personne.`,
      };
    case "account_created":
      return {
        subject: "Votre identifiant CALI",
        text: `Bienvenue chez CALI ! Votre identifiant est ${message.data.identifier}. Gardez-le : il est demandé à chaque connexion.`,
      };
    case "identifier_reminder":
      return {
        subject: "Votre identifiant CALI",
        text: `CaliEnglish : votre identifiant est ${message.data.identifier}. Il est demandé à chaque connexion.`,
      };
    case "password_reset":
      return {
        subject: "Nouveau mot de passe CaliEnglish",
        text: `Pour choisir un nouveau mot de passe, ouvrez ce lien (valable 30 minutes) :\n${message.data.url}\n\nSi vous n'avez rien demandé, ignorez ce message.`,
      };
    case "email_verify":
      return {
        subject: "Confirmez votre adresse e-mail",
        text: `Pour confirmer votre adresse e-mail, ouvrez ce lien (valable 24 heures) :\n${message.data.url}\n\nSi vous n'avez rien demandé, ignorez ce message.`,
      };
  }
}
