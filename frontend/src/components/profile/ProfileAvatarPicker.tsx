// @ts-nocheck
import { useMemo, useState } from "react";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import { AVATARS, AVATAR_CATEGORIES } from "src/config/avatars";
import "./profile.css";

/**
 * Selettore icona profilo: catalogo completo (48 avatar) con filtro per
 * categoria. Usato sia nell'onboarding dopo la registrazione sia nella
 * pagina Account, così l'esperienza è identica.
 */
export default function ProfileAvatarPicker({ value, onChange, compact = false }) {
  const [category, setCategory] = useState("Tutti");
  const items = useMemo(
    () => (category === "Tutti" ? AVATARS : AVATARS.filter((a) => a.category === category)),
    [category]
  );

  return (
    <div className={"pap" + (compact ? " pap--compact" : "")} data-testid="avatar-picker">
      <div className="pap__cats" role="tablist" aria-label="Categorie avatar">
        {AVATAR_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={category === cat}
            data-testid={`avatar-category-${cat.toLowerCase()}`}
            className={"pap__cat" + (category === cat ? " is-active" : "")}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>
      <div className="pap__grid" role="radiogroup" aria-label="Scegli la tua icona">
        {items.map((a) => {
          const selected = value === a.id;
          return (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`Avatar ${a.label}`}
              title={a.label}
              data-testid={`avatar-option-${a.id}`}
              className={"pap__item" + (selected ? " is-selected" : "")}
              style={{ "--pap-color": a.color }}
              onClick={() => onChange(a.id)}
            >
              <img src={a.src} alt="" loading="lazy" decoding="async" draggable="false" />
              <span className="pap__label">{a.label}</span>
              {selected ? (
                <span className="pap__check" aria-hidden="true">
                  <CheckRoundedIcon sx={{ fontSize: 16 }} />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
