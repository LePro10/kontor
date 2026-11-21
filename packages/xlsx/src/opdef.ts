/** Typed op helper shared by the feature modules. */
import { defineOp, type OpDef } from "@kontor/core";
import type { z } from "zod";
import type { Workbook } from "./workbook.js";

export const op = <S extends z.ZodType>(def: OpDef<Workbook, S>): OpDef<Workbook, S> => defineOp<Workbook, S>(def);
