import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { Activity } from "../models/Activity.js";
import { Note } from "../models/Note.js";

try {
  await connectDB();
  await Note.createCollection();
  await Note.createIndexes();
  await Activity.createIndexes();
  console.log("Note and notification indexes are ready.");
} catch (error) {
  console.error("Unable to create note indexes:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
