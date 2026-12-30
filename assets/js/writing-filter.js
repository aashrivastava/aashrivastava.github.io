// Topic filters on the writing page. A year heading hides when nothing under it matches.
document.addEventListener("DOMContentLoaded", () => {
  const buttons = document.querySelectorAll(".writing-filters button");
  const rows = document.querySelectorAll(".writing-list > *");

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const topic = button.dataset.filter;
      buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === button)));

      let heading = null;
      rows.forEach((row) => {
        if (row.classList.contains("writing-year")) {
          heading = row;
          heading.hidden = true;
          return;
        }
        row.hidden = topic !== "all" && !row.dataset.topics.split(" ").includes(topic);
        if (!row.hidden && heading) heading.hidden = false;
      });
    });
  });
});
