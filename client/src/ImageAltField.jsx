import React, { useId } from "react";

export default function ImageAltField({ value, onChange, disabled }) {
  const hint = useId();
  return (
    <label className="image-alt-field">Descrição da imagem (opcional)
      <textarea maxLength={300} rows={2} value={value} disabled={disabled} aria-describedby={hint}
        onChange={(event) => onChange(event.target.value)} placeholder="Ex.: Duas pessoas observam uma maquete sobre a mesa" />
      <small id={hint}>Descreva o que importa na foto. Leitores de tela leem esse texto.</small>
    </label>
  );
}
