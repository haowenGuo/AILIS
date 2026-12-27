// Restrict exclusions to known non-runtime subtrees. torch.testing, fixtures
// outside these trees, native libraries and distribution metadata stay intact.
export function includeAsrFile(relative, platform) {
    if (platform !== 'win32') return true;
    const name = relative.replaceAll('\\','/');
    return !/^(?:numpy|sympy|networkx|mpmath|setuptools|torch|fsspec|jinja2|huggingface_hub|transformers|accelerate|psutil)\/(?:.*\/)?(?:tests|test_suite|benchmarks|__tests__)(?:\/|$)/.test(name);
}
