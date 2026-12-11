import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { BandsField } from "./bands-field";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const submitted = () => Object.fromEntries(new FormData(document.querySelector("form")!));
const setup = () => {
  render(
    <form>
      <BandsField levels={{ lower: 75, upper: 90 }} />
    </form>,
  );
  return {
    lower: screen.getByRole<HTMLInputElement>("slider", { name: "Yellow from" }),
    upper: screen.getByRole<HTMLInputElement>("slider", { name: "Green from" }),
  };
};

test("it is one named group of two sliders that submits lower and upper as whole numbers", () => {
  const { lower, upper } = setup();

  expect(screen.getByRole("group", { name: "Rate bands" })).toBeTruthy();
  expect(submitted()).toEqual({ lower: "75", upper: "90" });
  expect([lower.getAttribute("aria-valuetext"), upper.getAttribute("aria-valuetext")]).toEqual(["75%", "90%"]);
  expect(screen.getByText("Green from 90%, yellow from 75%, red below")).toBeTruthy();
});

test.each([
  { thumb: "lower", keys: "{ArrowRight}", value: { lower: "80", upper: "90" } },
  { thumb: "lower", keys: "{ArrowLeft}{ArrowLeft}", value: { lower: "65", upper: "90" } },
  { thumb: "lower", keys: "{Home}", value: { lower: "0", upper: "90" } },
  { thumb: "upper", keys: "{ArrowRight}", value: { lower: "75", upper: "95" } },
  { thumb: "upper", keys: "{End}", value: { lower: "75", upper: "100" } },
  // The handles can't meet: each stops one step short of the other.
  { thumb: "lower", keys: "{End}", value: { lower: "85", upper: "90" } },
  { thumb: "lower", keys: "{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}", value: { lower: "85", upper: "90" } },
  { thumb: "upper", keys: "{Home}", value: { lower: "75", upper: "80" } },
] as const)("$keys on the $thumb handle submits $value", async ({ thumb, keys, value }) => {
  const user = userEvent.setup();
  const thumbs = setup();

  thumbs[thumb].focus();
  await user.keyboard(keys);

  expect(submitted()).toEqual(value);
  expect(thumbs[thumb].getAttribute("aria-valuetext")).toBe(`${value[thumb]}%`);
});

test("the summary follows the handles", async () => {
  const user = userEvent.setup();
  const { upper } = setup();

  upper.focus();
  await user.keyboard("{ArrowLeft}");

  expect(screen.getByText("Green from 85%, yellow from 75%, red below")).toBeTruthy();
});
