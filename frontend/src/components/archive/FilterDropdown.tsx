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
          height: 42, px: 1.6, minWidth: 0, width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, cursor: "pointer",
          borderRadius: "8px", border: `1px solid ${active ? "#e50914" : "#2b2b30"}`,
          bgcolor: active ? "#2a1214" : "#17171a", color: "#fff", fontFamily: "'Inter', sans-serif", fontSize: 14, fontWeight: active ? 600 : 500,
          transition: "background-color 150ms ease, border-color 150ms ease",
          "&:hover": { borderColor: active ? "#ff2a35" : "#4a4a52" },
        }}>
        <Typography component="span" noWrap sx={{ fontSize: 14, fontWeight: "inherit" }}>{selected ? selected.label : label}</Typography>
        <KeyboardArrowDownIcon sx={{ fontSize: 20, color: "#8a8a92", transition: "transform 250ms ease", transform: anchor ? "rotate(180deg)" : "none", flexShrink: 0 }} />
      </Box>

      <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: "bottom", horizontal: "left" }} transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: { mt: 0.75, bgcolor: "#151518", border: "1px solid #2b2b30", borderRadius: "8px", boxShadow: "0 12px 32px rgba(0,0,0,0.5)", p: 1, maxHeight: 420 }, "data-testid": `archive-filter-${id}-menu` } }}>
        <Box sx={{ display: "grid", gridAutoFlow: "column", gridTemplateRows: `repeat(${Math.min(ROWS_PER_COLUMN, options.length)}, auto)`, gridTemplateColumns: `repeat(${columns}, minmax(150px, auto))`, columnGap: 1 }}>
          {options.map((o) => {
            const on = String(o.key) === String(value);
            return (
              <Box key={o.key} component="button" type="button" onClick={() => pick(o.key)} data-testid={`archive-option-${id}-${o.key}`}
                sx={{ display: "flex", alignItems: "center", gap: 1.2, px: 1.2, py: 0.9, border: "none", borderRadius: "8px", cursor: "pointer", textAlign: "left",
                  bgcolor: on ? "#26262b" : "transparent", color: on ? "#fff" : "#cfcfd4", fontFamily: "'Inter', sans-serif", fontSize: 14, fontWeight: on ? 600 : 400,
                  "&:hover": { bgcolor: "#222226", color: "#fff" } }}>
                <Box sx={{ width: 14, height: 14, borderRadius: "50%", flexShrink: 0, border: `2px solid ${on ? "#e50914" : "#5a5a62"}`, bgcolor: on ? "#e50914" : "transparent" }} />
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
      <Box component="span" sx={{ fontSize: 13, color: "rgba(255,255,255,0.7)", minWidth: 58 }}>{o.label}</Box>
    </Box>
  );
};
