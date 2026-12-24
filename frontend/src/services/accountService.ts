import { API_URL } from "../utils/globals";
import api from "./api";
import i18n from "../i18n";

/** An application the account gave its identity to. */
export type ConnectedApp = {
  clientId: string;
  scope: string | null;
  since: string;
  lastUsed: string;
};

const ACCOUNT = `${API_URL}/v1/account`;

// E-mails leave in the reader's language.
const locale = () => ({ "Accept-Language": i18n.language?.slice(0, 2) || "en" });

/** The server's code (`WRONG_PASSWORD`…), for the page to word it. */
const call = async <T>(request: () => Promise<{ data: T }>): Promise<T> => {
  try {
    return (await request()).data;
  } catch (error: any) {
    const message = error.response?.data?.message;
    throw Array.isArray(message) ? message.join(", ") : message || "generic";
  }
};

export const accountService = {
  /** Everything held about the account, saved as a JSON file. */
  download: async (): Promise<void> => {
    const data = await call(() => api.get(`${ACCOUNT}/export`));
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `service-hub-data-${new Date().toISOString().slice(0, 10)}.json`;
    // In the page and revoked later, or Safari saves nothing.
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  /** Ends every session, this one included. */
  changePassword: (current: string, next: string) =>
    call(() => api.put(`${ACCOUNT}/password`, { current, next })),

  requestEmailChange: (email: string, password: string) =>
    call<{ sent: boolean }>(() =>
      api.post(`${ACCOUNT}/email`, { email, password }, { headers: locale() }),
    ),

  confirmEmailChange: (token: string) =>
    call<{ email: string }>(() => api.post(`${ACCOUNT}/email/confirm`, { token })),

  setLanguage: (language: string) =>
    call<{ language: string }>(() => api.put(`${ACCOUNT}/language`, { language })),

  requestDeletion: () =>
    call<{ sent: boolean }>(() => api.post(`${ACCOUNT}/deletion`, {}, { headers: locale() })),

  confirmDeletion: (token: string) =>
    call<{ deleted: boolean; filesLeft: number; userId: number }>(() =>
      api.post(`${ACCOUNT}/deletion/confirm`, { token }),
    ),

  leaveOrganization: () => call(() => api.delete(`${ACCOUNT}/organization`)),

  apps: () => call<ConnectedApp[]>(() => api.get(`${ACCOUNT}/apps`)),

  revokeApp: (clientId: string) =>
    call(() => api.delete(`${ACCOUNT}/apps/${encodeURIComponent(clientId)}`)),
};
