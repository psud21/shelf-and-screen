import type { Media } from "../lib/media";
import type { LogMode } from "../lib/activity";
import { createContext, useContext, type ReactNode } from "react";

/** Where the open library is kept, as the screens need to describe it. */
export type StorageKind = "github" | "browser" | "none";

export type SaveState = "idle" | "saving" | "saved" | "error";
type HubContextValue = {
  saveState: SaveState;
  storage: StorageKind;
  openStorage: () => void;
  log: (item?: Media, mode?: LogMode) => void;
  locked: boolean;
};
export const HubContext = createContext<HubContextValue>({
  saveState: "idle",
  storage: "none",
  openStorage() {},
  log() {},
  locked: false,
});
export const useHub = () => useContext(HubContext);

/** Shown wherever the sample library offers the way to a real one. */
export function ConnectButton({ children = "Connect your library" }: { children?: ReactNode }) {
  const { openStorage } = useHub();
  return (
    <button type="button" onClick={openStorage}>
      {children}
    </button>
  );
}

export function StorageLabel() {
  const { storage } = useHub();
  return (
    <>
      {storage === "github"
        ? "Private library · saved to your GitHub repository"
        : "Private library · saved in this browser only"}
    </>
  );
}
