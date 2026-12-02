"use client";

import * as React from "react";
import { motion, useReducedMotion, type Variants } from "framer-motion";

import { cn } from "@/lib/utils";

/**
 * AE WEDDINGS — Primitives d'animation (Framer Motion)
 *
 * Toutes les primitives respectent `prefers-reduced-motion` :
 * en cas de préférence système "réduire les animations", le contenu
 * est rendu statiquement (opacity 1, sans transformation).
 */

const AE_EASE = [0.21, 0.47, 0.32, 0.98] as const;

export interface AeRevealProps {
  children: React.ReactNode;
  className?: string;
  /** Délai avant déclenchement (s) */
  delay?: number;
  /** Décalage vertical initial (px) */
  y?: number;
  /** Décalage horizontal initial (px) */
  x?: number;
  /** Ne jouer l'animation qu'une fois (défaut : true) */
  once?: boolean;
}

/** Apparition en fondu + translation, déclenchée à l'entrée dans le viewport */
function AeReveal({
  children,
  className,
  delay = 0,
  y = 28,
  x = 0,
  once = true,
}: AeRevealProps) {
  const reduceMotion = useReducedMotion();

  if (reduceMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y, x }}
      whileInView={{ opacity: 1, y: 0, x: 0 }}
      viewport={{ once, margin: "-64px" }}
      transition={{ duration: 0.7, delay, ease: AE_EASE }}
    >
      {children}
    </motion.div>
  );
}

const staggerContainerVariants: Variants = {
  hidden: {},
  show: {
    transition: { staggerChildren: 0.12, delayChildren: 0.1 },
  },
};

const staggerItemVariants: Variants = {
  hidden: { opacity: 0, y: 24 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.6, ease: AE_EASE },
  },
};

/** Conteneur d'apparition en cascade pour grilles de cartes */
function AeStagger({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();

  if (reduceMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      variants={staggerContainerVariants}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: "-64px" }}
    >
      {children}
    </motion.div>
  );
}

/** Item d'une grille AeStagger */
function AeStaggerItem({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();

  if (reduceMotion) {
    return <div className={cn("min-w-0", className)}>{children}</div>;
  }

  return (
    <motion.div
      className={cn("min-w-0", className)}
      variants={staggerItemVariants}
    >
      {children}
    </motion.div>
  );
}

export { AeReveal, AeStagger, AeStaggerItem };
