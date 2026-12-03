// @ts-nocheck
import { useState } from "react";
import Box from "@mui/material/Box";
import Popover from "@mui/material/Popover";
import Typography from "@mui/material/Typography";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import StarIcon from "@mui/icons-material/Star";

const ROWS_PER_COLUMN = 10;

// Filter button + popover with radio-style options laid out in columns.
export default function FilterDropdown({ id, label, options = [], value, onChange, renderOption, testId }) {
  const [anchor, setAnchor] = useState(null);
  const selected = options.find((o) => String(o.key) === String(value));
  const active = value !== undefined && value !== null && value !== "";
  const columns = Math.max(1, Math.ceil(options.length / ROWS_PER_COLUMN));

  const pick = (key) => { onChange(String(key) === String(value) ? null : key); setAnchor(null); };

  return (
    <>
      <Box component="button" type="button" onClick={(e) => setAnchor(e.currentTarget)} data-testid={testId || `archive-filter-${id}`}
        aria-haspopup="true" aria-expanded={Boolean(anchor)}
        sx={{
          height: 44, pl: 2.2, pr: 1.4, minWidth: 0, display: "inline-flex", alignItems: "center", gap: 0.8, cursor: "pointer", boxSizing: "border-box",
          borderRadius: "999px", border: `1px solid ${active ? "#fff" : "rgba(255,255,255,0.14)"}`,
          bgcolor: active ? "#fff" : "rgba(255,255,255,0.07)", color: active ? "#0a0a0a" : "#fff",
          backdropFilter: "blur(24px) saturate(180%)", WebkitBackdropFilter: "blur(24px) saturate(180%)",
          boxShadow: active ? "0 6px 20px rgba(0,0,0,0.35)" : "inset 0 1px 0 rgba(255,255,255,0.22), 0 12px 30px rgba(0,0,0,0.3)",
          fontFamily: "var(--flixit-font, 'Inter', system-ui, sans-serif)", fontSize: 14.5, fontWeight: 600,
          transition: "background-color .25s ease, color .25s ease, transform .35s cubic-bezier(.34,1.4,.64,1)",
          "&:hover": { bgcolor: active ? "#fff" : "rgba(255,255,255,0.14)" },
          "&:active": { transform: "scale(.94)" },
        }}>
        <Typography component="span" noWrap sx={{ fontSize: 14, fontWeight: "inherit" }}>{selected ? selected.label : label}</Typography>
        <KeyboardArrowDownIcon sx={{ fontSize: 20, color: active ? "#0a0a0a" : "rgba(255,255,255,0.7)", transition: "transform 250ms ease", transform: anchor ? "rotate(180deg)" : "none", flexShrink: 0 }} />
      </Box>

      <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: "bottom", horizontal: "left" }} transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: { mt: 1.5, bgcolor: "rgba(20,20,24,0.88)", backgroundImage: "none", border: "1px solid rgba(255,255,255,0.14)", borderRadius: "24px",
          backdropFilter: "blur(30px) saturate(180%)", WebkitBackdropFilter: "blur(30px) saturate(180%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.2), 0 40px 90px rgba(0,0,0,0.7)", p: 1, maxHeight: 440 }, "data-testid": `archive-filter-${id}-menu` } }}>
        <Box sx={{ display: "grid", gridAutoFlow: "column", gridTemplateRows: `repeat(${Math.min(ROWS_PER_COLUMN, options.length)}, auto)`, gridTemplateColumns: `repeat(${columns}, minmax(150px, auto))`, columnGap: 1 }}>
          {options.map((o) => {
            const on = String(o.key) === String(value);
            return (
              <Box key={o.key} component="button" type="button" onClick={() => pick(o.key)} data-testid={`archive-option-${id}-${o.key}`}
                sx={{ display: "flex", alignItems: "center", gap: 1.2, px: 1.6, py: 1.1, border: "none", borderRadius: "999px", cursor: "pointer", textAlign: "left",
                  bgcolor: on ? "#fff" : "transparent", color: on ? "#0a0a0a" : "rgba(255,255,255,0.85)",
                  fontFamily: "var(--flixit-font, 'Inter', system-ui, sans-serif)", fontSize: 14, fontWeight: on ? 700 : 500,
                  transition: "background-color .2s ease", "&:hover": { bgcolor: on ? "#fff" : "rgba(255,255,255,0.08)", color: on ? "#0a0a0a" : "#fff" } }}>
                {renderOption ? renderOption(o) : o.label}
              </Box>
            );
          })}
        </Box>
      </Popover>
    </>
  );
}

// 1..10 progressive stars: N filled, the rest dimmed
export const ratingOption = (o) => {
  const n = Number(o.key) || 0;
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 1 }} data-testid={`rating-stars-${n}`}>
      <Box component="span" sx={{ display: "inline-flex", gap: "1px" }}>
        {Array.from({ length: 10 }).map((_, i) => (
          <StarIcon key={i} sx={{ fontSize: 13, color: i < n ? "#f5c518" : "rgba(255,255,255,0.18)" }} />
        ))}
      </Box>
      <Box component="span" sx={{ fontSize: 13, color: "inherit", opacity: 0.75, minWidth: 58 }}>{o.label}</Box>
    </Box>
  );
};
