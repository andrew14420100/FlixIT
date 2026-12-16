import { createTheme } from '@mui/material/styles';

/*
 * Tema del pannello admin: stesso linguaggio del sito (home).
 * Vetro scuro, pulsanti a pillola (bianco = azione principale, vetro = secondaria),
 * campi arrotondati con anello rosso al focus, titoli in Sora, testo in Inter.
 * ATTENZIONE classi DOM: CustomClassNameSetup rinomina Mui* -> Dg*
 * (MuiButton -> DgBtn); gli stati restano Mui-selected/Mui-checked/Mui-focused.
 * I selettori annidati qui sotto usano quindi .Dg*-*, non .Mui*-*: con .Mui
 * non matchavano e restavano solo i token piatti del tema.
 * Il grosso del restyle (shell, hover, animazioni, responsive, portali) sta in
 * components/admin-design.css, che con specificità maggiore vince sugli sx.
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
        root: { backgroundImage: 'linear-gradient(160deg, rgba(255,255,255,.055), transparent 48%)', backgroundColor: 'rgba(20,20,24,.9)', color: '#fff', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.09), 0 24px 60px rgba(0,0,0,.45)' },
        rounded: { borderRadius: 26 },
        outlined: { borderColor: 'rgba(255,255,255,.09)' },
      },
    },
    MuiCard: {
      styleOverrides: { root: { borderRadius: 26, border: '1px solid rgba(255,255,255,.11)', backgroundImage: 'linear-gradient(160deg, rgba(255,255,255,.055), transparent 48%)', backgroundColor: 'rgba(20,20,24,.9)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.09), 0 24px 60px rgba(0,0,0,.45)', transition: 'border-color .25s ease, transform .4s cubic-bezier(.34,1.56,.64,1), box-shadow .3s ease' } },
    },
    MuiPopover: {
      styleOverrides: {
        paper: {
          background: 'radial-gradient(320px 160px at 50% 0%, rgba(229,9,20,.14), transparent 72%), rgba(20,20,24,.94)',
          border: `1px solid ${line}`,
          borderRadius: 22,
          backdropFilter: 'blur(24px) saturate(175%)',
          WebkitBackdropFilter: 'blur(24px) saturate(175%)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18), 0 32px 80px rgba(0,0,0,.65), 0 10px 34px rgba(229,9,20,.32)',
        },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          background: 'radial-gradient(320px 160px at 50% 0%, rgba(229,9,20,.14), transparent 72%), rgba(20,20,24,.94)',
          border: `1px solid ${line}`,
          borderRadius: 22,
          backdropFilter: 'blur(24px) saturate(175%)',
          WebkitBackdropFilter: 'blur(24px) saturate(175%)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18), 0 32px 80px rgba(0,0,0,.65), 0 10px 34px rgba(229,9,20,.32)',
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
          '&:hover': { backgroundColor: 'rgba(255,255,255,.12)', color: '#fff', transform: 'translateX(2px)' },
          '&.Mui-selected, &.Mui-selected:hover': { background: 'linear-gradient(180deg,#fff,#e9e9ee)', color: '#09090c', fontWeight: 720, boxShadow: '0 6px 20px rgba(0,0,0,.35)' },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          background: 'radial-gradient(520px 240px at 50% 0%, rgba(229,9,20,.15), transparent 72%), linear-gradient(165deg, rgba(255,255,255,.05), transparent 48%), rgba(20,20,24,.94)',
          border: `1px solid ${line}`,
          borderRadius: 28,
          backdropFilter: 'blur(24px) saturate(175%)',
          WebkitBackdropFilter: 'blur(24px) saturate(175%)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18), 0 44px 110px rgba(0,0,0,.7), 0 10px 34px rgba(229,9,20,.32)',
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
          transition: 'background-color .22s ease, transform .4s cubic-bezier(.34,1.56,.64,1), border-color .22s ease, box-shadow .25s ease',
          '&:hover': { transform: 'translateY(-1px) scale(1.015)' },
          '&:active': { transform: 'scale(.97)' },
        },
        // Azione principale: pillola bianca, come «Dove guardarlo» sul sito
        contained: {
          backgroundColor: '#fff',
          color: '#09090c',
          '&:hover': { backgroundColor: '#e8e8e8' },
          '&.Mui-disabled': { backgroundColor: 'rgba(255,255,255,.18)', color: 'rgba(255,255,255,.5)' },
        },
        containedError: { background: 'linear-gradient(135deg,#ff3d4f,#e50914 55%,#a8127f)', color: '#fff', boxShadow: '0 10px 34px rgba(229,9,20,.32)', '&:hover': { background: 'linear-gradient(135deg,#ff3d4f,#e50914 55%,#a8127f)', boxShadow: '0 14px 40px rgba(229,9,20,.45)' } },
        containedSuccess: { backgroundColor: '#fff', color: '#09090c', '&:hover': { backgroundColor: '#e8e8e8' } },
        containedWarning: { backgroundColor: '#fff', color: '#09090c', '&:hover': { backgroundColor: '#e8e8e8' } },
        containedInfo: { backgroundColor: '#fff', color: '#09090c', '&:hover': { backgroundColor: '#e8e8e8' } },
        // Azione secondaria: pillola di vetro
        outlined: {
          backgroundColor: glass,
          borderColor: line,
          color: '#fff',
          '&:hover': { backgroundColor: 'rgba(255,255,255,.12)', borderColor: 'rgba(255,255,255,.28)' },
        },
        outlinedError: { color: '#ffb4b9', borderColor: 'rgba(229,9,20,.5)', backgroundColor: 'rgba(229,9,20,.12)', '&:hover': { backgroundColor: 'rgba(229,9,20,.22)', borderColor: 'rgba(229,9,20,.65)' } },
        textError: { color: '#ff8a93', '&:hover': { backgroundColor: 'rgba(229,9,20,.14)', color: '#ffb4b9' } },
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
          backgroundColor: 'rgba(255,255,255,.055)',
          border: '1px solid rgba(255,255,255,.1)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.12)',
          transition: 'background-color .2s ease, color .2s ease, border-color .2s ease, transform .35s cubic-bezier(.34,1.56,.64,1)',
          '&:hover': { backgroundColor: 'rgba(229,9,20,.16)', borderColor: 'rgba(229,9,20,.42)', color: '#fff', transform: 'translateY(-1px) scale(1.05)' },
          '&:active': { transform: 'scale(.94)' },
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
          '& .DgOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,.13)' },
          '&:hover': { backgroundColor: 'rgba(255,255,255,.08)' },
          '&:hover .DgOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,.26)' },
          '&.Mui-focused': { backgroundColor: 'rgba(255,255,255,.04)', boxShadow: '0 0 0 4px rgba(229,9,20,.22)' },
          '&.Mui-focused .DgOutlinedInput-notchedOutline': { borderColor: red, borderWidth: 1 },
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
      defaultProps: {
        MenuProps: {
          PaperProps: { sx: { mt: 1, maxHeight: 420 } },
          MenuListProps: { dense: false },
          transitionDuration: { enter: 220, exit: 140 },
        },
      },
      styleOverrides: {
        icon: { color: 'rgba(255,255,255,.75)', right: 12, transition: 'transform .35s cubic-bezier(.34,1.56,.64,1), color .2s ease' },
        iconOpen: { transform: 'rotate(180deg)', color: '#ff5a63' },
        select: { borderRadius: 16, '&:focus': { backgroundColor: 'transparent', borderRadius: 16 } },
      },
    },
    MuiAutocomplete: {
      styleOverrides: {
        paper: { background: 'rgba(20,20,24,.97)', border: `1px solid ${line}`, borderRadius: 22, boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18), 0 30px 80px rgba(0,0,0,.6)' },
        listbox: { padding: 6 },
        option: { borderRadius: 14, minHeight: 44, '&[aria-selected="true"]': { backgroundColor: '#fff', color: '#09090c', fontWeight: 700 } },
        tag: { borderRadius: 999 },
      },
    },
    MuiBackdrop: {
      styleOverrides: { root: { backgroundColor: 'rgba(4,4,6,.72)', backdropFilter: 'blur(8px)' } },
    },
    MuiListItemButton: {
      styleOverrides: { root: { borderRadius: 16, transition: 'background-color .2s ease, transform .2s ease', '&:hover': { backgroundColor: glass }, '&.Mui-selected': { backgroundColor: '#fff', color: '#09090c' } } },
    },
    MuiTableRow: {
      styleOverrides: { root: { transition: 'background-color .18s ease' } },
    },
    MuiTablePagination: {
      styleOverrides: {
        root: { color: 'rgba(255,255,255,.62)' },
        select: { borderRadius: 999, paddingLeft: 12 },
        actions: { '& .DgIconBtn-root': { borderRadius: 999 } },
      },
    },
    MuiPaginationItem: {
      styleOverrides: {
        root: { borderRadius: 999, color: 'rgba(255,255,255,.78)', '&:hover': { backgroundColor: 'rgba(255,255,255,.12)' }, '&.Mui-selected': { backgroundColor: '#fff', color: '#09090c', fontWeight: 800 } },
      },
    },
    MuiSkeleton: {
      defaultProps: { animation: 'wave' },
      styleOverrides: { root: { backgroundColor: 'rgba(255,255,255,.08)', borderRadius: 16 } },
    },
    MuiBadge: {
      styleOverrides: { badge: { background: 'linear-gradient(135deg,#FF3D4F,#E50914 55%,#A8127F)', color: '#fff', fontWeight: 800, boxShadow: '0 6px 18px rgba(229,9,20,.35)' } },
    },
    MuiToggleButtonGroup: {
      styleOverrides: { root: { borderRadius: 999, backgroundColor: 'rgba(20,20,24,.9)', border: `1px solid ${line}`, padding: 4, gap: 2 } },
    },
    MuiToggleButton: {
      styleOverrides: { root: { border: 0, borderRadius: '999px !important', textTransform: 'none', fontWeight: 680, color: 'rgba(255,255,255,.68)', '&.Mui-selected': { backgroundColor: '#fff', color: '#09090c' }, '&:hover': { backgroundColor: 'rgba(255,255,255,.1)', color: '#fff' } } },
    },
    MuiAccordion: {
      styleOverrides: { root: { backgroundColor: '#141418', border: '1px solid rgba(255,255,255,.09)', borderRadius: '20px !important', boxShadow: 'none', '&:before': { display: 'none' } } },
    },
    MuiSwitch: {
      styleOverrides: {
        switchBase: { '&.Mui-checked': { color: '#fff' }, '&.Mui-checked + .DgSwitch-track': { background: 'linear-gradient(135deg,#ff3d4f,#e50914 55%,#a8127f)', opacity: 1, boxShadow: '0 10px 34px rgba(229,9,20,.32)' } },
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
        head: { color: 'rgba(255,255,255,.55)', fontWeight: 800, fontSize: 12, letterSpacing: '.07em', textTransform: 'uppercase', backgroundColor: 'rgba(22,22,27,.94)', position: 'sticky', top: 0, zIndex: 2 },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 999, fontWeight: 650, backgroundColor: glass, border: `1px solid ${line}` },
        colorSuccess: { backgroundColor: 'rgba(70,211,105,.16)', color: '#7ee89c', borderColor: 'rgba(70,211,105,.32)' },
        colorError: { backgroundColor: 'rgba(229,9,20,.16)', color: '#ff8a93', borderColor: 'rgba(229,9,20,.38)' },
        colorPrimary: { backgroundColor: 'rgba(229,9,20,.16)', color: '#ff8a93', borderColor: 'rgba(229,9,20,.38)' },
        colorWarning: { backgroundColor: 'rgba(252,211,77,.14)', color: '#fcd34d', borderColor: 'rgba(252,211,77,.3)' },
        colorInfo: { backgroundColor: 'rgba(255,255,255,.12)', color: '#fff', borderColor: 'rgba(255,255,255,.2)' },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: { borderRadius: 18, alignItems: 'center', backgroundColor: 'rgba(20,20,24,.96)', border: `1px solid ${line}`, color: '#fff' },
        standardError: { borderColor: 'rgba(229,9,20,.5)', '& .DgAlert-icon': { color: '#ff8a93' } },
        standardSuccess: { borderColor: 'rgba(70,211,105,.4)', '& .DgAlert-icon': { color: '#7ee89c' } },
        standardWarning: { borderColor: 'rgba(252,211,77,.38)', '& .DgAlert-icon': { color: '#fcd34d' } },
        standardInfo: { '& .DgAlert-icon': { color: '#ff8a93' } },
        filledError: { backgroundColor: 'rgba(20,20,24,.97)', border: '1px solid rgba(229,9,20,.6)', color: '#fff' },
        filledSuccess: { backgroundColor: 'rgba(20,20,24,.97)', border: '1px solid rgba(70,211,105,.5)', color: '#fff' },
        filledWarning: { backgroundColor: 'rgba(20,20,24,.97)', border: '1px solid rgba(252,211,77,.45)', color: '#fff' },
        filledInfo: { backgroundColor: 'rgba(20,20,24,.97)', border: `1px solid ${line}`, color: '#fff' },
      },
    },
    MuiSnackbarContent: {
      styleOverrides: { root: { borderRadius: 999, padding: '8px 18px', fontWeight: 650, background: 'rgba(20,20,24,.97)', border: `1px solid ${line}`, boxShadow: 'inset 0 1px 0 rgba(255,255,255,.18), 0 26px 64px rgba(0,0,0,.6), 0 10px 34px rgba(229,9,20,.32)' } },
    },
    MuiLinearProgress: {
      styleOverrides: { root: { borderRadius: 999, backgroundColor: 'rgba(255,255,255,.1)' }, bar: { borderRadius: 999, background: 'linear-gradient(90deg,#FF3D4F,#E50914 55%,#A8127F)', boxShadow: '0 0 14px rgba(229,9,20,.65)' } },
    },
    MuiCircularProgress: {
      defaultProps: { color: 'primary', 'aria-label': 'Caricamento' },
    },
    MuiDivider: {
      styleOverrides: { root: { borderColor: 'rgba(255,255,255,.08)' } },
    },
    MuiAvatar: {
      styleOverrides: { root: { border: `1px solid ${line}`, backgroundColor: 'rgba(255,255,255,.12)', fontWeight: 750 } },
    },
    MuiDrawer: {
      styleOverrides: { paper: { background: 'radial-gradient(420px 240px at 50% 0%, rgba(229,9,20,.14), transparent 72%), rgba(18,18,22,.94)', borderColor: line, color: '#fff', backdropFilter: 'blur(24px) saturate(175%)', WebkitBackdropFilter: 'blur(24px) saturate(175%)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.16), 0 24px 60px rgba(0,0,0,.48), 0 10px 34px rgba(229,9,20,.32)' } },
    },
    MuiAppBar: {
      styleOverrides: { root: { background: 'linear-gradient(180deg, rgba(12,12,16,.96), rgba(9,9,12,.9))', backdropFilter: 'blur(20px) saturate(160%)', WebkitBackdropFilter: 'blur(20px) saturate(160%)', borderBottom: '1px solid rgba(255,255,255,.09)', boxShadow: '0 14px 36px rgba(0,0,0,.45)', color: '#fff' } },
    },
    MuiDialogContent: {
      styleOverrides: { root: { padding: '14px 26px', color: 'rgba(255,255,255,.88)' }, dividers: { borderColor: 'rgba(255,255,255,.09)' } },
    },
    MuiDialogContentText: {
      styleOverrides: { root: { color: 'rgba(255,255,255,.66)' } },
    },
    MuiCardHeader: {
      styleOverrides: { root: { padding: '20px 22px 8px' }, title: { fontFamily: sora, fontWeight: 700, letterSpacing: '-.02em' }, subheader: { color: 'rgba(255,255,255,.62)' } },
    },
    MuiCardContent: {
      styleOverrides: { root: { padding: '16px 22px', '&:last-child': { paddingBottom: 20 } } },
    },
    MuiCardActions: {
      styleOverrides: { root: { padding: '10px 16px 18px', gap: 8 } },
    },
    MuiFormLabel: {
      styleOverrides: { root: { color: 'rgba(255,255,255,.62)', '&.Mui-focused': { color: '#fff' }, '&.Mui-error': { color: '#ff8a93' } }, asterisk: { color: '#ff5a63' } },
    },
    MuiInputBase: {
      styleOverrides: { root: { color: '#fff' }, input: { caretColor: '#ff5a63' } },
    },
    MuiNativeSelect: {
      styleOverrides: { select: { borderRadius: 16, '& option': { backgroundColor: '#141418', color: '#fff' } }, icon: { color: '#ff5a63' } },
    },
    MuiSlider: {
      styleOverrides: {
        root: { color: red },
        rail: { backgroundColor: 'rgba(255,255,255,.18)', opacity: 1 },
        track: { background: 'linear-gradient(90deg,#ff3d4f,#e50914 55%,#a8127f)', border: 0, boxShadow: '0 0 12px rgba(229,9,20,.55)' },
        thumb: { backgroundColor: '#fff', boxShadow: '0 4px 14px rgba(0,0,0,.5), 0 10px 34px rgba(229,9,20,.32)' },
        valueLabel: { background: 'rgba(20,20,24,.97)', border: `1px solid ${line}`, borderRadius: 12 },
      },
    },
    MuiAccordionSummary: {
      styleOverrides: { root: { minHeight: 52, '&:hover': { backgroundColor: 'rgba(255,255,255,.04)' } }, expandIconWrapper: { color: '#ff5a63' } },
    },
    MuiBreadcrumbs: {
      styleOverrides: { root: { color: 'rgba(255,255,255,.62)' }, separator: { color: 'rgba(255,255,255,.4)' } },
    },
    MuiLink: {
      styleOverrides: { root: { color: '#ff8a93', textUnderlineOffset: 3, '&:hover': { color: '#fff' } } },
    },
    MuiListItemIcon: {
      styleOverrides: { root: { color: '#ff5a63', minWidth: 38 } },
    },
    MuiRating: {
      styleOverrides: { root: { color: '#ff5a63' }, iconEmpty: { color: 'rgba(255,255,255,.3)' } },
    },
  },
});

export default adminTheme;
