/** Contrats des files BullMQ partagés entre l'API (producteur) et le worker (consommateur). */
export const NOTIFICATIONS_QUEUE = "notifications";
export const MAINTENANCE_QUEUE = "maintenance";

export interface SmsJob {
  notificationId: string;
  /** Numéro E.164. */
  to: string;
  template: "otp";
  /** Variables du modèle. Le code OTP n'est JAMAIS écrit en base, seulement dans la tâche. */
  data: Record<string, string>;
}

export type MaintenanceJobName = "purge-auth";
