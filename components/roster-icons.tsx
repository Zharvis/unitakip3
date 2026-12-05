"use client";

import {
  BookUser as BookUserIcon,
  Layers as LayersIcon,
  Shapes as ShapesIcon,
  Users as UsersIcon,
  type LucideProps,
} from "lucide-react";

// The Roster's guide icons, behind a client boundary like a Module's (docs/module-conventions.md):
// each is a component defined here, not a re-export from lucide-react.
export const BookUser = (props: LucideProps) => <BookUserIcon {...props} />;
export const Layers = (props: LucideProps) => <LayersIcon {...props} />;
export const Shapes = (props: LucideProps) => <ShapesIcon {...props} />;
export const Users = (props: LucideProps) => <UsersIcon {...props} />;
