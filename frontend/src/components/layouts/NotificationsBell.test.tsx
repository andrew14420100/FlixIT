// @ts-nocheck
// L'ambiente Jest del repo non risolve react-router/dom: la shell non
// viene montata, servono solo le sue costanti/funzioni pure.
jest.mock("react-router-dom", () => ({
  useNavigate: () => () => {},
  useLocation: () => ({ pathname: "/" }),
  useParams: () => ({}),
  Outlet: () => null,
  Link: () => null,
  NavLink: () => null,
}));
import { notificationCounts, sortPersonalNotifications, timeAgo } from "./NotificationsBell";

describe("centro notifiche: gerarchia e conteggi", () => {
  it("messaggi personali: non lette prime, poi dal più recente", () => {
    const items = [
      { id: "vecchia-letta", read: true, created_at: "2026-12-16T10:00:00Z" },
      { id: "nuova-vecchia", read: false, created_at: "2026-12-15T10:00:00Z" },
      { id: "nuova-recente", read: false, created_at: "2026-12-16T12:00:00Z" },
      { id: "letta-recente", read: true, created_at: "2026-12-16T13:00:00Z" },
    ];
    expect(sortPersonalNotifications(items).map((item) => item.id)).toEqual([
      "nuova-recente",
      "nuova-vecchia",
      "letta-recente",
      "vecchia-letta",
    ]);
    // L'elenco originale non viene mutato.
    expect(items[0].id).toBe("vecchia-letta");
  });

  it("le versioni del sito contano come una sola scheda nel totale", () => {
    const items = [
      { id: "release-2", type: "version", read: false },
      { id: "release-1", type: "version", read: false },
      { id: "ticket-1", type: "ticket_reply", read: false },
      { id: "ticket-2", type: "ticket_reply", read: true },
    ];
    expect(notificationCounts(items, 2)).toEqual({ total: 3, unread: 2 });
    expect(notificationCounts([], 0)).toEqual({ total: 0, unread: 0 });
    expect(notificationCounts(null, -3)).toEqual({ total: 0, unread: 0 });
  });

  it("tempo trascorso in italiano", () => {
    const now = Date.parse("2026-12-16T12:00:00Z");
    expect(timeAgo("2026-12-16T11:59:40Z", now)).toBe("adesso");
    expect(timeAgo("2026-12-16T11:30:00Z", now)).toBe("30 min fa");
    expect(timeAgo("", now)).toBe("");
  });
});
