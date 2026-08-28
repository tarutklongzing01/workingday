import express from "express";

const app = express();
const port = Number(process.env.PORT || 4173);

app.use(express.static("."));
app.listen(port, "127.0.0.1", () => {
    console.log(`WorkingDay is running at http://127.0.0.1:${port}`);
});
