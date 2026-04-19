import type { LifeArea, LifeAreaColors } from "./types";

export const LIFE_AREA_COLORS: Record<LifeArea, LifeAreaColors> = {
  work: {
    bg: "#E6F1FB",
    border: "#185FA5",
    text: "#0C447C",
    badge: "#85B7EB",
  },
  home: {
    bg: "#FAEEDA",
    border: "#D97706",
    text: "#633806",
    badge: "#EF9F27",
  },
  family: {
    bg: "#EEEDFE",
    border: "#534AB7",
    text: "#3C3489",
    badge: "#AFA9EC",
  },
  creative: {
    bg: "#E1F5EE",
    border: "#0F6E56",
    text: "#085041",
    badge: "#5DCAA5",
  },
};

export const PRIORITY_COLORS = {
  overdue: {
    bg: "#FCEBEB",
    text: "#A32D2D",
  },
  dueSoon: {
    bg: "#FAEEDA",
    text: "#854F0B",
  },
  onTrack: {
    bg: "#E1F5EE",
    text: "#0F6E56",
  },
};

import { USER_CONTEXT } from "./user-context";

export const LIFE_AREA_LABELS: Record<LifeArea, string> = {
  work: USER_CONTEXT.companyName,
  home: "Home",
  family: "Family",
  creative: "Creative",
};
