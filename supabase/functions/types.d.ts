declare namespace Supabase {
  namespace ai {
    class Session {
      constructor(model: string);
      run(
        input: string,
        options?: { mean_pool?: boolean; normalize?: boolean },
      ): Promise<ArrayLike<number>>;
    }
  }
}

declare namespace Deno {
  function serve(
    handler: (req: Request) => Response | Promise<Response>,
  ): void;
}
