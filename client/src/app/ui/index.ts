/**
 * ui/ — le système de design d'ArakIce. Un seul point d'import :
 *
 *   import { Button, IconButton, Card, SectionHeader, … } from "../ui";
 *
 * Tokens (couleurs, tailles de texte, focus) : `ui/tokens.css`.
 * Règles d'usage : `ui/README.md`. Ce qui reste à supprimer : `ui/LEGACY.md`.
 */
export { Button, buttonClasses, type ButtonVariant, type ButtonSize } from "./Button";
export { IconButton, type IconButtonVariant } from "./IconButton";
export { Card, CardAction } from "./Card";
export { SectionHeader } from "./SectionHeader";
export { PageHeader } from "./PageHeader";
export { SearchField } from "./SearchField";
export { SegmentedControl } from "./SegmentedControl";
export { LinkTabs } from "./LinkTabs";
export { ChipTabs } from "./ChipTabs";
export { EmptyState } from "./EmptyState";
export { Spinner } from "./Spinner";
export { Dialog } from "./Dialog";
export { Notice } from "./Notice";
export { Switch } from "./Switch";
