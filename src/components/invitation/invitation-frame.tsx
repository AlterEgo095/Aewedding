"use client";

import * as React from "react";

/**
 * AE WEDDINGS — Cadre d'affichage de l'invitation (iframe isolée)
 *
 * Le HTML de l'invitation est un document autonome généré par le moteur
 * de gabarit (styles inline, polices propres au document) : il est rendu
 * dans une iframe `srcDoc` — isolée du style global de l'application.
 */

type InvitationFrameProps = {
  htmlContent: string;
  weddingName: string;
  className?: string;
};

export function InvitationFrame({
  htmlContent,
  weddingName,
  className,
}: InvitationFrameProps) {
  return (
    <div
      className={
        "overflow-hidden rounded-2xl border border-gold/25 bg-surface shadow-[0_30px_90px_rgba(0,0,0,0.5)] " +
        (className ?? "")
      }
    >
      <iframe
        title={`Invitation — ${weddingName}`}
        srcDoc={htmlContent}
        sandbox="allow-same-origin"
        loading="lazy"
        className="h-[72vh] min-h-[560px] w-full border-0 bg-transparent"
      />
    </div>
  );
}
