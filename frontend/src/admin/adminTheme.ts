import { createTheme } from '@mui/material/styles';

/*
 * Tema del pannello admin: stesso linguaggio del sito.
 * Vetro scuro, pulsanti a pillola (bianco = azione principale, vetro = secondaria),
 * campi arrotondati con anello rosso al focus, titoli in Sora, testo in Inter.
 */
const inter = '"Inter", "Helvetica Neue", Helvetica, Arial, sans-serif';
const sora = '"Sora", "Inter", sans-serif';
const glass = 'rgba(255,255,255,.07)';
const line = 'rgba(255,255,255,.14)';
const red = '#e50914';

const adminTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: red, light: '#ff5962', dark: '#b20710', contrastText: '#fff' },
    secondary: { main: '#ffffff', contrastText: '#09090c' },
    success: { main: '#46d369' },
    error: { main: '#ff5962' },
    background: { default: '#09090c', paper: '#141418' },
    text: { primary: '#ffffff', secondary: 'rgba(255,255,255,.62)' },
    divider: 'rgba(255,255,255,.1)',
  },
  typography: {
    fontFamily: inter,
    h1: { fontFamily: sora, fontWeight: 700, letterSpacing: '-.03em' },
    h2: { fontFamily: sora, fontWeight: 700, letterSpacing: '-.03em' },
    h3: { fontFamily: sora, fontWeight: 700, letterSpacing: '-.02em' },
    h4: { fontFamily: sora, fontWeight: 700, letterSpacing: '-.02em' },
    h5: { fontFamily: sora, fontWeight: 700, letterSpacing: '-.02em' },
    h6: { fontFamily: sora, fontWeight: 700, letterSpacing: '-.01em' },
    subtitle1: { fontWeight: 650 },
    subtitle2: { fontWeight: 700 },
    button: { textTransform: 'none', fontWeight: 700, letterSpacing: 0 },
  },
  shape: { borderRadius: 16 },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { fontFamily: inter, backgroundColor: '#09090c', WebkitFontSmoothing: 'antialiased' },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: 'none', backgroundColor: '#141418' },
        rounded: { borderRadius: 24 },
        outlined: { borderColor: 'rgba(255,255,255,.09)' },
      },
    },
    MuiCard: {
      styleOverrides: { root: { borderRadius: 24, border: '1px solid rgba(255,255,255,.09)', backgroundColor: '#141418' } },
    },
    MuiPopover: {
      styleOverrides: {
        paper: {
          background: 'rgba(20,20,24,.97)',
          border: `1px solid ${line}`,
          borderRadius: 22,
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18), 0 30px 80px rgba(0,0,0,.6)',
        },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          background: 'rgba(20,20,24,.97)',
          border: `1px solid ${line}`,
          borderRadius: 22,
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18), 0 30px 80px rgba(0,0,0,.6)',
        },
        list: { padding: 6 },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          minHeight: 44,
          borderRadius: 14,
          fontSize: 14.5,
          color: 'rgba(255,255,255,.82)',
          '&:hover': { backgroundColor: 'rgba(255,255,255,.07)', color: '#fff' },
          '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: '#fff', color: '#09090c' },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          background: 'rgba(20,20,24,.98)',
          border: `1px solid ${line}`,
          borderRadius: 28,
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18), 0 40px 100px rgba(0,0,0,.65)',
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: { root: { fontFamily: sora, fontWeight: 700, fontSize: 20, padding: '22px 24px 8px' } },
    },
    MuiDialogActions: {
      styleOverrides: { root: { padding: '12px 20px 20px', gap: 8 } },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: { background: 'rgba(20,20,24,.97)', border: `1px solid ${line}`, borderRadius: 12, fontSize: 12.5, padding: '6px 10px' },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          borderRadius: 999,
          minHeight: 42,
          padding: '8px 20px',
          fontSize: 14.5,
          transition: 'background-color .2s ease, transform .2s ease, border-color .2s ease',
          '&:active': { transform: 'scale(.97)' },
        },
        // Azione principale: pillola bianca, come «Dove guardarlo» sul sito
        contained: {
          backgroundColor: '#fff',
          color: '#09090c',
          '&:hover': { backgroundColor: '#e8e8e8' },
          '&.Mui-disabled': { backgroundColor: 'rgba(255,255,255,.18)', color: 'rgba(255,255,255,.5)' },
        },
        containedError: { backgroundColor: red, color: '#fff', '&:hover': { backgroundColor: '#c40812' } },
        // Azione secondaria: pillola di vetro
        outlined: {
          backgroundColor: glass,
          borderColor: line,
          color: '#fff',
          '&:hover': { backgroundColor: 'rgba(255,255,255,.12)', borderColor: 'rgba(255,255,255,.28)' },
        },
        outlinedError: { color: '#ff8a93', borderColor: 'rgba(255,89,98,.45)' },
        text: {
          color: 'rgba(255,255,255,.8)',
          '&:hover': { backgroundColor: 'rgba(255,255,255,.07)', color: '#fff' },
        },
        sizeSmall: { minHeight: 34, padding: '4px 14px', fontSize: 13.5 },
        sizeLarge: { minHeight: 52, padding: '10px 26px', fontSize: 16 },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          color: 'rgba(255,255,255,.82)',
          '&:hover': { backgroundColor: 'rgba(255,255,255,.08)', color: '#fff' },
        },
      },
    },
    MuiFab: {
      styleOverrides: { root: { backgroundColor: '#fff', color: '#09090c', '&:hover': { backgroundColor: '#e8e8e8' } } },
    },
    // Campi di scrittura: come nella pagina «Accedi»
    MuiTextField: {
      defaultProps: { variant: 'outlined' },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 16,
          backgroundColor: 'rgba(255,255,255,.06)',
          transition: 'background-color .2s ease, box-shadow .2s ease',
          '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,.13)' },
          '&:hover': { backgroundColor: 'rgba(255,255,255,.08)' },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,.26)' },
          '&.Mui-focused': { backgroundColor: 'rgba(255,255,255,.04)', boxShadow: '0 0 0 4px rgba(229,9,20,.22)' },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: red, borderWidth: 1 },
        },
        input: { padding: '14px 16px', '&::placeholder': { color: 'rgba(255,255,255,.4)', opacity: 1 } },
        inputSizeSmall: { padding: '11px 14px' },
      },
    },
    MuiFilledInput: {
      styleOverrides: {
        root: {
          borderRadius: 16,
          backgroundColor: 'rgba(255,255,255,.06)',
          '&:before, &:after': { display: 'none' },
          '&:hover': { backgroundColor: 'rgba(255,255,255,.08)' },
          '&.Mui-focused': { backgroundColor: 'rgba(255,255,255,.04)', boxShadow: '0 0 0 4px rgba(229,9,20,.22)' },
        },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: { color: 'rgba(255,255,255,.62)', '&.Mui-focused': { color: '#fff' } },
      },
    },
    MuiSelect: {
      styleOverrides: { icon: { color: 'rgba(255,255,255,.7)' } },
    },
    MuiSwitch: {
      styleOverrides: {
        switchBase: { '&.Mui-checked': { color: '#fff' }, '&.Mui-checked + .MuiSwitch-track': { backgroundColor: red, opacity: 1 } },
        track: { borderRadius: 999, backgroundColor: 'rgba(255,255,255,.3)' },
      },
    },
    MuiCheckbox: {
      styleOverrides: { root: { color: 'rgba(255,255,255,.5)', '&.Mui-checked': { color: red } } },
    },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 44 },
        indicator: { height: 3, borderRadius: 3, backgroundColor: red },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: { minHeight: 44, textTransform: 'none', fontWeight: 650, fontSize: 14.5, color: 'rgba(255,255,255,.62)', '&.Mui-selected': { color: '#fff' } },
      },
    },
    MuiTableContainer: {
      styleOverrides: { root: { borderRadius: 20, border: '1px solid rgba(255,255,255,.08)' } },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderBottomColor: 'rgba(255,255,255,.07)', fontSize: 14 },
        head: { color: 'rgba(255,255,255,.55)', fontWeight: 700, fontSize: 12.5, letterSpacing: '.04em', textTransform: 'uppercase', backgroundColor: '#18181d' },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 999, fontWeight: 650, backgroundColor: glass, border: `1px solid ${line}` },
        colorSuccess: { backgroundColor: 'rgba(70,211,105,.16)', color: '#7ee89c', borderColor: 'rgba(70,211,105,.32)' },
        colorError: { backgroundColor: 'rgba(229,9,20,.16)', color: '#ff8a93', borderColor: 'rgba(229,9,20,.38)' },
        colorPrimary: { backgroundColor: 'rgba(229,9,20,.16)', color: '#ff8a93', borderColor: 'rgba(229,9,20,.38)' },
        colorWarning: { backgroundColor: 'rgba(252,211,77,.14)', color: '#fcd34d', borderColor: 'rgba(252,211,77,.3)' },
      },
    },
    MuiAlert: {
      styleOverrides: { root: { borderRadius: 16, alignItems: 'center' } },
    },
    MuiSnackbarContent: {
      styleOverrides: { root: { borderRadius: 16, background: 'rgba(20,20,24,.97)', border: `1px solid ${line}` } },
    },
    MuiLinearProgress: {
      styleOverrides: { root: { borderRadius: 999, backgroundColor: 'rgba(255,255,255,.1)' }, bar: { borderRadius: 999, backgroundColor: red } },
    },
    MuiCircularProgress: {
      defaultProps: { color: 'primary', 'aria-label': 'Caricamento' },
    },
    MuiDivider: {
      styleOverrides: { root: { borderColor: 'rgba(255,255,255,.08)' } },
    },
    MuiAvatar: {
      styleOverrides: { root: { border: `1px solid ${line}` } },
    },
  },
});

export default adminTheme;
