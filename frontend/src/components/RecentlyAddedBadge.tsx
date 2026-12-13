// @ts-nocheck
import { isRecentlyAdded } from "src/utils/recentlyAdded";
import "./recently-added-badge.css";

/**
 * Banner «Appena aggiunto» sulla locandina: compare solo se il titolo è
 * entrato nel catalogo negli ultimi 14 giorni (vedi utils/recentlyAdded).
 * `stacked` lo fa scendere sotto il badge «In arrivo» quando ci sono entrambi.
 */
export default function RecentlyAddedBadge({ addedAt, stacked = false }) {
  if (!isRecentlyAdded(addedAt)) return null;
  return (
    <span className={"dg-recent-badge" + (stacked ? " is-stacked" : "")} data-testid="recently-added-badge">
      <span className="dg-recent-badge__dot" aria-hidden="true" />
      <span className="dg-recent-badge__text">Appena aggiunto</span>
    </span>
  );
}
