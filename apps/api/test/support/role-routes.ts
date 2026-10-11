import { Router } from "express";
import { USER_ROLES } from "@atlas/shared";
import { requireRole } from "../../src/middleware/user-context.js";

export function createRoleTestRouter(): Router {
  const router = Router();
  for (const role of USER_ROLES) {
    router.get(`/__test/roles/${role.toLowerCase()}`, requireRole(role), (_req, res) => {
      res.status(200).json({ role });
    });
  }
  return router;
}
