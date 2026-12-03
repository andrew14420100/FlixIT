// @ts-nocheck
import { unstable_ClassNameGenerator as ClassNameGenerator } from "@mui/material/className";
import "./runtimeIntegrityBootstrap";
import "./playerAdsBootstrap";

// Prefisso delle classi MUI nel DOM: il marchio del sito, non quello di un'altra azienda.
ClassNameGenerator.configure((componentName) => {
  let newComponentName = componentName;
  newComponentName = newComponentName.replace("Mui", "Dg");
  newComponentName = newComponentName.replace("Button", "Btn");
  return newComponentName;
});
