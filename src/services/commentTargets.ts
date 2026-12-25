// What a comment is on (2026-12-24, replies): a process, or something a
// package takes comments on that is no process (a proposal). One answer for
// both: its title, its page and who made it. The comment list uses `authorId`
// for the "Author" label; the digest uses all three for "Replies to you".

import { getProcess } from "./processService.js";
import { inputTargetInfo } from "./packageContributions.js";
import { processDetailPath } from "../processes/registry.js";

export interface CommentTarget {
  title: string;
  /** Its page, a local path ("/proposal/…"). */
  path: string;
  /** Who made it, or null when its owner does not say. */
  authorId: string | null;
}

export async function describeCommentTarget(id: string): Promise<CommentTarget | null> {
  const process = await getProcess(id);
  if (process) {
    return {
      title: process.title,
      path: processDetailPath(process.definition.type, id),
      authorId: process.createdBy || null,
    };
  }
  return inputTargetInfo(id);
}
