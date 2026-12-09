/**
 * gencow/index.ts — Entry point
 *
 * Gencow runtime loads this file and registers procedures and createCrud via defineApi.
 *
 * @example createCrud
 * ```ts
 * import { createCrud } from "./runtime";
 * import { tasks } from "./schema";
 *
 * export const tasksCrud = createCrud(tasks);
 * export const { list, get, create, update, remove } = tasksCrud;
 * ```
 *
 * @example custom procedure
 * ```ts
 * import { procedure } from "./runtime";
 * import { v } from "@gencow/core";
 *
 * export const search = procedure.query
 *   .name("tasks.search")
 *   .input(v.object({ keyword: v.string() }))
 *   .handler(async ({ context: ctx, input }) => { ... });
 * ```
 */
import "./runtime";

import { defineApi } from "@gencow/core";
import { answerInquiry, catalog } from "./inquiries";
import { listFiles, uploadFile } from "./storageAdmin";
import { faqAccess, faqDelete, faqExport, faqList, faqPreview, faqSave } from "./faqAdmin";
import { documentActivate, documentArchive, documentDetail, documentEdit, documentFaqLinks, documentList,
    documentOriginal, documentRetry, documentSave, documentUpload } from "./documentsAdmin";
import { contactArchive, contactList, contactSave } from "./contactsAdmin";
import { ragReindex, ragSearch, ragStatus } from "./ragAdmin";

export default defineApi({
    procedures: { answerInquiry, catalog, listFiles, uploadFile, faqAccess, faqDelete, faqExport, faqList, faqPreview, faqSave,
        documentActivate, documentArchive, documentDetail, documentEdit, documentFaqLinks, documentList,
        documentOriginal, documentRetry, documentSave, documentUpload, contactArchive, contactList, contactSave,
        ragReindex, ragSearch, ragStatus },
});
