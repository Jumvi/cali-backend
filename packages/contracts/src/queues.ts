/** Contrats des files BullMQ partagés entre l'API (producteur) et le worker (consommateur). */
export const NOTIFICATIONS_QUEUE = "notifications";
export const MAINTENANCE_QUEUE = "maintenance";

/**
 * Variables de chaque modèle de message. Les codes et les liens ne sont JAMAIS écrits en
 * base, seulement dans la tâche (supprimée après envoi).
 */
export interface NotificationTemplates {
  otp: { code: string };
  account_created: { identifier: string };
  identifier_reminder: { identifier: string };
  /** E-mail uniquement. */
  password_reset: { url: string };
  /** E-mail uniquement. */
  email_verify: { url: string };
}
export type NotificationTemplate = keyof NotificationTemplates;

export type NotificationJob = {
  [T in NotificationTemplate]: {
    notificationId: string;
    channel: "SMS" | "EMAIL";
    /** Numéro E.164 ou adresse e-mail. */
    to: string;
    template: T;
    data: NotificationTemplates[T];
  };
}[NotificationTemplate];

export type MaintenanceJobName = "purge-auth";
