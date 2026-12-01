import mongoose from "mongoose";

const recipientSchema = new mongoose.Schema({
  staffId: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", required: true },
  name: { type: String, required: true, trim: true },
  role: { type: String, enum: ["admin", "supervisor"], required: true },
  readAt: { type: Date, default: null },
}, { _id: false });

const noteSchema = new mongoose.Schema({
  noteCode: { type: String, required: true, unique: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true, trim: true },
  priority: { type: String, enum: ["normal", "high", "urgent"], default: "normal" },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", required: true },
  senderName: { type: String, required: true, trim: true },
  senderRole: { type: String, enum: ["admin", "supervisor"], required: true },
  recipientType: { type: String, enum: ["admin", "supervisor", "all_supervisors"], required: true },
  recipients: { type: [recipientSchema], validate: [(items) => items.length > 0, "At least one recipient is required"] },
  clientRequestId: { type: String, default: undefined },
  revision: { type: Number, default: 0 },
}, { timestamps: true });

noteSchema.index({ senderId: 1, createdAt: -1 });
noteSchema.index({ "recipients.staffId": 1, createdAt: -1 });
noteSchema.index({ clientRequestId: 1 }, { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } });

export const Note = mongoose.model("Note", noteSchema);
