import { createContext, useContext, useEffect, useId } from "react";

// Local UI warning only: edits remain in the mounted project and are never persisted here.
export const ProjectEditsContext = createContext(null);

export function useProjectEdits(dirty) {
  const register = useContext(ProjectEditsContext);
  const id = useId();
  useEffect(() => {
    if (dirty && register) return register(id);
  }, [dirty, register, id]);
}
