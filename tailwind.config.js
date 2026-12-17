export default {
  content: ['./index.html', './*.tsx', './components/**/*.tsx'],
        theme: {
          extend: {
            colors: {
              nsp: {
                bg: '#121212',
                card: '#1E1E1E',
                primary: '#E63946',
                text: '#FFFFFF',
                sub: '#AAAAAA',
                success: '#2A9D8F',
                warning: '#E9C46A',
                input: '#2C2C2C',
                border: '#333333'
              }
            },
            fontFamily: {
              sans: ['Inter', 'sans-serif'],
            }
          }
        }
      };
