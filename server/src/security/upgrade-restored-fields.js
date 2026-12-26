import {protectModeration} from "./moderation-fields.js";
import { protectResumes } from "./resume-fields.js";
import { protectCards } from "./card-fields.js";
import { protectDrafts } from "../post-drafts.js";
import { protectCases } from "./case-fields.js";
import { protectDevices } from "./devices.js";
import { protectFilters, protectCollections } from "./feed-fields.js";
import { protectMessages } from "./message-body.js";
import { protectSchedule } from "./scheduled-messages.js";
import { protectSpaceContent } from "./space-content.js";
import { verifyFieldKey } from "./rotate-fields.js";
import { vault } from "./vault.js";

// Run in the unpublished destination after rotating the existing envelopes.
// The source may predate field protection, or have stopped between batches.
export function finishRestoredFields(db, key) {
  const fields = vault(key);
  verifyFieldKey(db,fields);
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
  protectModeration(db,fields);
  protectCards(db,fields);
  protectResumes(db,fields);
  protectDevices(db,fields);
  protectFilters(db,fields);
  protectCollections(db,fields);
  protectSchedule(db,fields);
  protectMessages(db,fields);
  protectSpaceContent(db,fields);
  if (table.get("post_drafts")) protectDrafts(db,fields);
  for (const name of ["appeals","chat_reports","post_reports","comment_reports"])
    if (table.get(name)) protectCases(db,fields,name);
}
