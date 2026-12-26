export type UiPanel = "cart" | "orders" | "profile" | "budget" | "group";
export type UiSort = "Featured" | "Top rated" | "Name" | "Lowest price";
export type UiCuisine =
  | "All"
  | "South Indian"
  | "North Indian"
  | "Biryani"
  | "Street Food"
  | "Chinese"
  | "Healthy"
  | "Seafood"
  | "Desserts";
export type UiCity =
  | "Bengaluru"
  | "Chennai"
  | "Delhi"
  | "Hyderabad"
  | "Mumbai"
  | "Pune";

export type UiAction =
  | { type: "open_panel"; panel: UiPanel; budget?: number }
  | {
      type: "explore";
      cuisine?: UiCuisine;
      search?: string;
      onlyOpen?: boolean;
      sort?: UiSort;
      savedOnly?: boolean;
      reset?: boolean;
    }
  | {
      type: "open_menu";
      restaurantId: string;
      restaurantName: string;
      menuSearch?: string;
    }
  | { type: "city"; city: UiCity }
  | { type: "voice"; enabled: boolean }
  | { type: "scroll"; target: "top" | "explore" }
  | { type: "home" };
