import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';
export default [
 {ignores:['dist/**','**/node_modules/**','.firebase/**','coverage/**']},
 {files:['**/*.{js,jsx,cjs}'],...js.configs.recommended,rules:{...js.configs.recommended.rules,'no-unused-vars':'warn','no-empty':['error',{allowEmptyCatch:true}]}},
 {files:['functions/**/*.cjs','scripts/**/*.cjs','*.config.js'],languageOptions:{globals:globals.node}},
 {files:['src/**/*.{js,jsx}'],languageOptions:{globals:globals.browser,parserOptions:{ecmaFeatures:{jsx:true}}},plugins:{react,'react-hooks':hooks},rules:{'react/jsx-uses-vars':'error','react/jsx-uses-react':'error','react-hooks/rules-of-hooks':'error','react-hooks/exhaustive-deps':'warn'}},
];
