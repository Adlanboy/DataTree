import { useLanguage } from "./Locale.jsx";
import React, { useId } from "react";

export default function ImageAltField({ value, onChange, disabled }) {
  const { t } = useLanguage();
  const hint = useId();
  return (
    <label className="image-alt-field">{t("Descrição da imagem (opcional)")}
      <textarea maxLength={300} rows={2} value={value} disabled={disabled} aria-describedby={hint}
        onChange={(event) => onChange(event.target.value)} placeholder={t("Ex.: Duas pessoas observam uma maquete sobre a mesa")} />
      <small id={hint}>{t("Descreva o que importa na foto. Leitores de tela leem esse texto.")}</small>
    </label>
  );
}
